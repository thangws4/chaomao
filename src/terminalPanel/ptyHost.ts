import { createRequire } from 'node:module'
import { join } from 'node:path'
import { inheritedOverrides, processEnv, type Env } from '../core/env'
import { shellKind } from '../core/terminalManager'

interface Disposable { dispose(): void }
export interface Pty {
  pid: number
  onData(listener: (data: string) => void): Disposable
  onExit(listener: (event: { exitCode: number, signal?: number }) => void): Disposable
  resize(cols: number, rows: number): void
  write(data: string): void
  pause(): void
  resume(): void
  kill(signal?: string): void
}

export interface Shell { file: string, args: string[] }
interface SpawnOptions { cwd: string, env: NodeJS.ProcessEnv, cols: number, rows: number }
interface Binding {
  spawn(file: string, args: string[], options: SpawnOptions & { name: string }): Pty
}

export function terminalEnv(patch: Env, base = process.env) {
  const clean = { ...base }
  for (const key of inheritedOverrides(base)) delete clean[key]
  for (const key of Object.keys(clean)) {
    if (/^(VSCODE_|ELECTRON_RUN_AS_NODE$|ELECTRON_NO_ATTACH_CONSOLE$|CHROME_DESKTOP$|GDK_BACKEND$)/i.test(key)) delete clean[key]
  }
  return processEnv({ ...patch, TERM: 'xterm-256color', COLORTERM: 'truecolor' }, clean)
}

export function shellProfile(fallback: string, profile?: { path?: string | string[], args?: string[] }): Shell {
  const file = (Array.isArray(profile?.path) ? profile.path[0] : profile?.path) || fallback
  const kind = shellKind(file)
  const args = profile?.args
  if (Array.isArray(args) && args.every(a => typeof a === 'string')) return { file, args }
  return { file, args: kind === 'posix' || kind === 'fish' ? ['-l', '-i'] : [] }
}

export class PtyHost {
  private warned = false
  constructor(private readonly root: string, private readonly remote: boolean,
    private readonly warn: (reason: string) => void,
    private readonly load: (file: string) => unknown = createRequire(join(root, 'package.json'))) {}

  fallback(reason: string) {
    if (!this.warned) this.warn(reason)
    this.warned = true
  }

  spawn(shell: Shell, options: SpawnOptions): Pty | undefined {
    const dirs = this.remote ? ['node_modules'] : ['node_modules', 'node_modules.asar']
    let reason = 'Không nạp được node-pty'
    for (const dir of dirs) {
      let binding: Binding
      try { binding = this.load(join(this.root, dir, 'node-pty')) as Binding }
      catch { continue }
      if (typeof binding?.spawn !== 'function') {
        reason = 'node-pty thiếu spawn'
        continue
      }
      try {
        const pty = binding.spawn(shell.file, shell.args, { ...options, name: 'xterm-256color' })
        const api = ['onData', 'onExit', 'write', 'resize', 'pause', 'resume', 'kill'] as const
        if (Number.isSafeInteger(pty.pid) && pty.pid > 1 && api.every(k => typeof pty[k] === 'function')) return pty
        reason = 'API node-pty không tương thích'
        if (typeof pty.kill === 'function') pty.kill()
        else if (Number.isSafeInteger(pty.pid) && pty.pid > 1) process.kill(pty.pid)
      } catch { reason = 'Không tạo được PTY cho shell' }
      break
    }
    this.fallback(reason)
  }
}
