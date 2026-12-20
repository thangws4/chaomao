import { spawn, type ChildProcess } from 'node:child_process'
import { join } from 'node:path'
import { processEnv, type Env } from './env'

export function killTree(child: ChildProcess) {
  if (!child.pid) return
  if (process.platform === 'win32') {
    const taskkill = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe')
    const killer = spawn(taskkill, ['/pid', String(child.pid), '/T', '/F'], {
      shell: false, windowsHide: true, stdio: 'ignore'
    })
    killer.on('error', () => child.kill())
    killer.on('exit', code => { if (code) child.kill() })
  } else {
    try { process.kill(-child.pid, 'SIGKILL') }
    catch { child.kill('SIGKILL') }
  }
}

interface Options {
  cwd?: string
  env?: Env
  signal?: AbortSignal
  timeoutMs?: number
}

export function exec(file: string, args: readonly string[], options: Options = {}) {
  const { signal, timeoutMs = 15_000 } = options
  return new Promise<{ code: number | null, stdout: string, stderr: string }>((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('Aborted'))
    const child = spawn(file, args, {
      cwd: options.cwd, env: processEnv(options.env ?? {}), shell: false,
      detached: process.platform !== 'win32', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']
    })
    let stdout = '', stderr = ''
    let failure: Error | undefined
    const abort = () => stop('Aborted')
    const timer = setTimeout(() => stop('Timeout'), timeoutMs)
    function stop(reason: string) {
      if (failure) return
      failure = new Error(reason)
      killTree(child)
      child.stdout.destroy()
      child.stderr.destroy()
    }
    signal?.addEventListener('abort', abort, { once: true })
    child.stdout.setEncoding('utf8').on('data', data => { stdout += data })
    child.stderr.setEncoding('utf8').on('data', data => { stderr += data })
    child.once('error', (error: NodeJS.ErrnoException) =>
      stop(error.code === 'ENOENT' ? 'ENOENT' : 'Không chạy được tiến trình'))
    child.once('close', code => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
      if (failure) reject(failure)
      else resolve({ code, stdout, stderr })
    })
  })
}
