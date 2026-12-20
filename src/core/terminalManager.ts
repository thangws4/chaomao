import { accountEnv, type Env } from './env'
import type { Account, ProviderAdapter } from './types'

type Shell = 'posix' | 'powershell' | 'cmd'

export function shellKind(path: string): Shell {
  const file = path.split(/[\\/]/).pop()?.replace(/\.exe$/i, '').toLowerCase()
  if (file === 'pwsh' || file === 'powershell') return 'powershell'
  return file === 'cmd' ? 'cmd' : 'posix'
}

export function quoteArgv(argv: readonly string[], shell: Shell) {
  if (!argv[0] || argv.some(arg => /[\p{Cc}\u2028\u2029]/u.test(arg))) {
    throw new Error('Lệnh terminal không hợp lệ')
  }
  switch (shell) {
    case 'posix':
      return argv.map(s => "'" + s.replaceAll("'", "'\\''") + "'").join(' ')
    case 'powershell':
      if (argv.some(s => /[\u2018-\u201b]/.test(s))) throw new Error('Dấu nháy PowerShell không an toàn')
      return '& ' + argv.map(s => "'" + s.replaceAll("'", "''") + "'").join(' ')
    case 'cmd':
      // cmd mở rộng biến kể cả bên trong nháy kép. Không gửi lệnh nếu có thể bị thay đổi.
      if (argv.some(s => /[%!]/.test(s)) || argv[0].includes('"')) {
        throw new Error('Đối số có thể bị cmd mở rộng')
      }
      // Đóng nháy cho cmd, escape dấu nháy cho cmd (^) và CRT (\\), rồi mở lại.
      return argv.map(arg => '"' + arg.split('"').map(part =>
        part.replace(/\\+$/, tail => tail + tail)).join('"\\^""') + '"').join(' ')
  }
}

interface Terminal {
  readonly name: string
  readonly shellIntegration?: { executeCommand(command: string): unknown }
  show(): void
  sendText(text: string): void
  dispose(): void
}

interface TerminalHost<T extends Terminal> {
  shell(): string
  reuse(): boolean
  column(names: Set<string>): number
  create(name: string, env: Env, column: number): T
  onClose(handler: (terminal: T) => void): { dispose(): void }
}

export class TerminalManager<T extends Terminal> {
  private readonly owners = new Map<T, string>()
  private readonly pending = new Map<string, Promise<T>>()
  private readonly closeListener
  private disposed = false

  constructor(private readonly host: TerminalHost<T>, closed: (id: string) => void) {
    this.closeListener = host.onClose(terminal => {
      const owner = this.owners.get(terminal)
      if (!owner) return
      this.owners.delete(terminal)
      closed(owner)
    })
  }

  owner(terminal: T) { return this.owners.get(terminal) }
  terminals(id: string) {
    return [...this.owners.keys()].filter(t => this.owner(t) === id)
  }

  open(account: Account, adapter: ProviderAdapter, options: { newTab?: boolean, login?: boolean } = {}) {
    if (adapter.id !== account.provider) throw new Error('Sai nhà cung cấp')
    const id = account.id
    const reuse = !options.newTab && !options.login && this.host.reuse()
    if (reuse) {
      const existing = this.terminals(id).at(-1)
      if (existing) {
        existing.show()
        return Promise.resolve(existing)
      }
      const pending = this.pending.get(id)
      if (pending) return pending
    }
    const creating = adapter.prepareHome(account).then(() => {
      const argv = options.login ? adapter.loginArgs(account) : adapter.launchArgs(account)
      const env = { ...adapter.env(account), ...accountEnv(account) }
      if (adapter.id === 'antigravity') {
        for (const key of Object.keys(env)) if (key === 'HOME' || key.startsWith('XDG_')) delete env[key]
      }
      const name = { claude: 'Claude', codex: 'Codex', antigravity: 'Antigravity' }[account.provider]
      return this.create(id, name + ' · ' + account.label, env, argv)
    })
    if (!reuse) return creating
    this.pending.set(id, creating)
    return creating.finally(() => this.pending.delete(id))
  }

  create(id: string, name: string, env: Env, argv: string[]) {
    if (this.disposed) throw new Error('Terminal manager đã đóng')
    const command = quoteArgv(argv, shellKind(this.host.shell()))
    const names = new Set([...this.owners.keys()].map(t => t.name))
    const terminal = this.host.create(name, env, this.host.column(names))
    this.owners.set(terminal, id)
    terminal.show()
    if (terminal.shellIntegration) terminal.shellIntegration.executeCommand(command)
    else terminal.sendText(command)
    return terminal
  }

  close(id: string) {
    for (const terminal of this.terminals(id)) terminal.dispose()
  }

  dispose() {
    this.disposed = true
    this.closeListener.dispose()
    this.owners.clear()
  }
}
