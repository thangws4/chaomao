import { ChangeEvent } from './event'
import type { Env } from './env'
import { providerNames, type Account, type ProviderAdapter } from './types'

type Shell = 'fish' | 'unknown' | 'posix' | 'powershell' | 'cmd'

export function shellKind(path: string): Shell {
  const file = path.split(/[\\/]/).pop()?.replace(/\.exe$/i, '').toLowerCase()
  if (file?.startsWith('pwsh') || file === 'powershell') return 'powershell'
  if (file === 'cmd' || file === 'fish') return file
  return file && ['bash', 'zsh', 'sh', 'dash', 'ksh', 'ash'].includes(file) ? 'posix' : 'unknown'
}

export function quoteArgv(argv: readonly string[], shell: Shell) {
  if (!argv[0] || argv.some(arg => /[\p{Cc}\u2028\u2029]/u.test(arg))) {
    throw new Error('Invalid terminal command')
  }
  switch (shell) {
    case 'unknown': throw new Error('This shell requires Shell Integration to run commands safely')
    case 'fish':
      return argv.map(s => "'" + s.replaceAll('\\', '\\\\').replaceAll("'", "\\'") + "'").join(' ')
    case 'posix':
      return argv.map(s => "'" + s.replaceAll("'", "'\\''") + "'").join(' ')
    case 'powershell':
      if (argv.some(s => /[\u2018-\u201b]/.test(s))) throw new Error('Unsafe quotation marks for PowerShell')
      if (argv.some(s => !s || s.includes('"') || (/\s/.test(s) && s.endsWith('\\')))) {
        throw new Error('This version of PowerShell cannot pass the argument')
      }
      return '& ' + argv.map(s => "'" + s.replaceAll("'", "''") + "'").join(' ')
    case 'cmd':
      // cmd mở rộng biến kể cả bên trong nháy kép. Không gửi lệnh nếu có thể bị thay đổi.
      if (argv.some(s => /[%!]/.test(s)) || argv[0].includes('"')) {
        throw new Error('Command Prompt might expand this argument')
      }
      // Đóng nháy cho cmd, escape dấu nháy cho cmd (^) và CRT (\\), rồi mở lại.
      return argv.map(arg => '"' + arg.split('"').map(part =>
        part.replace(/\\+$/, tail => tail + tail)).join('"\\^""') + '"').join(' ')
  }
}

/** Without a session ID, Claude Code lets the user choose one of the sessions in the cloud. */
export interface Resume { sessionId?: string; cwd: string }

export function canResume(provider: Account['provider'], id: unknown): id is string {
  return provider !== 'antigravity' && typeof id === 'string' && /^[A-Za-z0-9._-]{1,128}$/.test(id) &&
    !id.startsWith('-') && id !== '.' && id !== '..'
}

interface Terminal {
  readonly name: string
  readonly shellIntegration?: { executeCommand(command: string, args: string[]): unknown }
  show(): void
  sendText(text: string): void
  dispose(): void
}

interface TerminalHost<T extends Terminal> {
  shell(): string
  reuse(): boolean
  column(names: Set<string>): number
  create(name: string, env: Env, column: number, cwd?: string): T
  onIntegration(handler: (terminal: T) => void): { dispose(): void }
  onEnd(handler: (terminal: T, execution: unknown) => void): { dispose(): void }
  onClose(handler: (terminal: T) => void): { dispose(): void }
}

export class TerminalManager<T extends Terminal> {
  private readonly owners = new Map<T, string>()
  private readonly pending = new Map<string, Promise<T>>()
  private readonly changed = new ChangeEvent<string>()
  readonly onDidChange = this.changed.subscribe
  private readonly waiting = new Map<T, () => void>()
  private readonly loginTabs = new WeakSet<T>()
  private readonly login = new Map<T, unknown>()
  private readonly endListener
  private readonly closeListener
  private disposed = false

  private active?: T

  activeChanged(terminal: T | undefined) {
    const last = this.active
    this.active = terminal
    if (last && last !== terminal && this.login.has(last) && this.login.get(last) === undefined) {
      this.login.delete(last)
      const id = this.owner(last)
      if (id) this.loginEnded(id)
    }
  }

  constructor(private readonly host: TerminalHost<T>, closed: (id: string) => void,
    private readonly loginEnded: (id: string) => void) {
    const complete = (t: T) => {
      const id = this.owner(t)
      if (this.login.delete(t) && id) loginEnded(id)
    }
    this.endListener = host.onEnd((t, execution) => {
      if (this.login.get(t) === execution) complete(t)
    })
    this.closeListener = host.onClose(terminal => {
      const owner = this.owners.get(terminal)
      if (!owner) return
      this.waiting.get(terminal)?.()
      complete(terminal)
      this.owners.delete(terminal)
      this.changed.fire(owner)
      closed(owner)
    })
  }

  owner(terminal: T) { return this.owners.get(terminal) }
  terminals(id: string) {
    return [...this.owners.keys()].filter(t => this.owner(t) === id)
  }

  open(account: Account, adapter: ProviderAdapter, options: { newTab?: boolean, login?: boolean, resume?: Resume } = {}) {
    if (adapter.id !== account.provider) throw new Error('The provider does not match the account')
    const id = account.id
    const resume = options.resume
    if (resume && (options.login || !(resume.sessionId === undefined ? account.provider === 'claude' : canResume(account.provider, resume.sessionId)))) throw new Error('Invalid session')
    const reuse = !resume && !options.newTab && !options.login && this.host.reuse()
    if (reuse) {
      const existing = this.terminals(id).filter(t => !this.loginTabs.has(t)).at(-1)
      if (existing) {
        existing.show()
        return Promise.resolve(existing)
      }
      const pending = this.pending.get(id)
      if (pending) return pending
    }
    const creating = adapter.prepareHome(account).then(() => {
      const argv = options.login ? adapter.loginArgs(account) : [...adapter.launchArgs(account)]
      if (resume && resume.sessionId === undefined) argv.push('--teleport')
      else if (resume?.sessionId) {
        if (account.provider === 'codex' && !account.isSystemDefault && !argv.includes('--no-daemon')) argv.push('--no-daemon')
        argv.push(account.provider === 'codex' ? 'resume' : '--resume', resume.sessionId)
      }
      const env = adapter.env(account, 'shell')
      const name = providerNames[account.provider]
      return this.create(id, name + ' · ' + account.label, env, argv, options.login, resume?.cwd)
    })
    if (!reuse) return creating
    this.pending.set(id, creating)
    return creating.finally(() => this.pending.delete(id))
  }

  private waitForIntegration(terminal: T) {
    if (terminal.shellIntegration) return
    return new Promise<void>(resolve => {
      const done = () => {
        clearTimeout(timer)
        listener.dispose()
        this.waiting.delete(terminal)
        resolve()
      }
      const timer = setTimeout(done, 3000)
      const listener = this.host.onIntegration(t => { if (t === terminal && t.shellIntegration) done() })
      this.waiting.set(terminal, done)
    })
  }

  async create(id: string, name: string, env: Env, argv: string[], login = false, cwd?: string) {
    if (this.disposed) throw new Error('The terminal manager is closed')
    const shell = shellKind(this.host.shell())
    const command = shell === 'unknown' ? undefined : quoteArgv(argv, shell)
    const names = new Set([...this.owners.keys()].map(t => t.name))
    const terminal = this.host.create(name, env, this.host.column(names), cwd)
    if (login) this.loginTabs.add(terminal)
    this.owners.set(terminal, id)
    this.changed.fire(id)
    terminal.show()
    await this.waitForIntegration(terminal)
    if (!this.owners.has(terminal)) return terminal
    try {
      let execution: unknown
      // Chỉ dùng overload argv với đối số đã kiểm tra.
      if (terminal.shellIntegration && argv.every(arg => /^[a-zA-Z0-9._-]+$/.test(arg))) {
        execution = terminal.shellIntegration.executeCommand(argv[0], argv.slice(1))
      } else terminal.sendText(command ?? quoteArgv(argv, shell))
      if (login) this.login.set(terminal, execution)
      return terminal
    } catch (error) {
      terminal.dispose()
      throw error
    }
  }

  async close(id: string) {
    const terminals = this.terminals(id)
    if (!terminals.length) return
    await new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(timer)
        listener.dispose()
      }
      const timer = setTimeout(() => {
        cleanup()
        reject(new Error('Could not close the terminal'))
      }, 5000)
      const listener = this.onDidChange(() => {
        if (!this.terminals(id).length) {
          cleanup()
          resolve()
        }
      })
      for (const terminal of terminals) terminal.dispose()
    })
  }

  dispose() {
    this.disposed = true
    this.closeListener.dispose()
    this.endListener.dispose()
    for (const done of this.waiting.values()) done()
    this.login.clear()
    this.changed.dispose()
    this.owners.clear()
  }
}
