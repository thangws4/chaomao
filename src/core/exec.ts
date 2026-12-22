import { spawn, type ChildProcess } from 'node:child_process'
import { statSync, constants, accessSync } from 'node:fs'
import { delimiter, dirname, isAbsolute, join } from 'node:path'
import { quoteArgv } from './terminalManager'
import { childEnv, type Env } from './env'

export async function killTree(child: ChildProcess) {
  if (!child.pid) return
  const exited = child.exitCode !== null || child.signalCode !== null ? undefined :
    new Promise<void>(resolve => child.once('close', () => resolve()))
  if (process.platform === 'win32') {
    if (!exited) return
    const taskkill = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe')
    const killer = spawn(taskkill, ['/pid', String(child.pid), '/T', '/F'], {
      shell: false, windowsHide: true, stdio: 'ignore'
    })
    killer.on('error', () => child.kill())
    killer.on('exit', code => { if (code) child.kill() })
    await new Promise<void>(resolve => killer.once('close', () => resolve()))
  } else {
    try { process.kill(-child.pid, 'SIGKILL') }
    catch { child.kill('SIGKILL') }
  }
  await exited
}

interface Options {
  cwd?: string
  env: Env
  signal?: AbortSignal
  timeoutMs?: number
  /** Written to stdin, for values that must not appear in the process list. */
  input?: string
}

function nativeCodex(shim: string) {
  if (!/[\\/]codex\.(cmd|bat)$/i.test(shim)) return
  const npm = join(dirname(shim), 'node_modules', '@openai')
  const pkg = 'codex-win32-' + process.arch
  const triple = (process.arch === 'arm64' ? 'aarch64' : 'x86_64') + '-pc-windows-msvc'
  for (const root of [join(npm, pkg), join(npm, 'codex/node_modules/@openai', pkg), join(npm, 'codex')]) {
    const file = join(root, 'vendor', triple, 'bin', 'codex.exe')
    if (statSync(file, { throwIfNoEntry: false })?.isFile()) return file
  }
}

export function resolveCli(file: string, env: NodeJS.ProcessEnv, windows = process.platform === 'win32') {
  const path = env.PATH ?? env.Path ?? ''
  const extensions = (env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD').split(';')
    .filter(ext => /^\.(exe|com|bat|cmd)$/i.test(ext))
  const suffixes = windows && !/\.(exe|com|bat|cmd)$/i.test(file) ? extensions : ['']
  for (const dir of isAbsolute(file) ? [''] : path.split(delimiter).filter(isAbsolute)) {
    for (const suffix of suffixes) {
      const candidate = join(dir, file + suffix)
      try {
        if (!windows) accessSync(candidate, constants.X_OK)
        if (statSync(candidate).isFile()) return candidate
      } catch { /* thử thư mục tiếp theo */ }
    }
  }
}

export function windowsCommand(path: string, args: readonly string[]) {
  if (!/\.(cmd|bat)$/i.test(path)) return { file: path, args }
  if (args.some(arg => arg.includes('"'))) throw new Error('The Windows shim does not support double quotes')
  const command = quoteArgv([path, ...args], 'cmd')
  return {
    file: join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'cmd.exe'),
    args: ['/d', '/s', '/c', '"' + command + '"'], windowsVerbatimArguments: true
  }
}

export function spawnCli(file: string, args: readonly string[], patch: Env, cwd?: string) {
  const env = childEnv(patch)
  const windows = process.platform === 'win32'
  const path = windows ? resolveCli(file, env) : file
  if (!path) throw new Error('ENOENT')
  const command = windows ? windowsCommand(nativeCodex(path) ?? path, args) : { file: path, args }
  let child
  try {
    child = spawn(command.file, command.args, {
      cwd, env, shell: false, windowsHide: true, detached: !windows, stdio: 'pipe',
      windowsVerbatimArguments: command.windowsVerbatimArguments
    })
  } catch (error) {
    throw spawnError(error as NodeJS.ErrnoException)
  }
  // Out of file descriptors, Node returns a process without pipes and emits 'error' afterwards.
  if (!(child as ChildProcess).stdin) {
    child.on('error', () => {})
    throw new Error('Could not start the process')
  }
  return child
}

export function spawnError(error: NodeJS.ErrnoException) {
  if (error.code === 'ENOENT') return new Error('ENOENT')
  if (error.code === 'EINVAL') return new Error('Invalid CLI path or arguments')
  return new Error('Could not start the process')
}

export function exec(file: string, args: readonly string[], options: Options) {
  const { signal, timeoutMs = 15_000 } = options
  return new Promise<{ code: number | null, stdout: string, stderr: string }>((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('Aborted'))
    const child = spawnCli(file, args, options.env, options.cwd)
    child.stdin.on('error', () => {}).end(options.input)
    let stdout = '', stderr = ''
    let failure: Error | undefined
    let stopped: Promise<void> | undefined
    const abort = () => stop('Aborted')
    const timer = setTimeout(() => stop('Timeout'), timeoutMs)
    function stop(reason: string) {
      if (failure) return
      failure = new Error(reason)
      stopped = killTree(child)
      child.stdout.destroy()
      child.stderr.destroy()
    }
    signal?.addEventListener('abort', abort, { once: true })
    child.stdout.setEncoding('utf8').on('data', data => { stdout += data })
    child.stderr.setEncoding('utf8').on('data', data => { stderr += data })
    child.once('error', (error: NodeJS.ErrnoException) =>
      stop(spawnError(error).message))
    child.once('close', code => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
      if (failure) void stopped?.then(() => reject(failure), reject)
      else resolve({ code, stdout, stderr })
    })
  })
}
