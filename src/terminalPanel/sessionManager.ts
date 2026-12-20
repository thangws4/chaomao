import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { env, l10n, window, workspace, type Uri, type WebviewPanel } from 'vscode'
import { ChangeEvent } from '../core/event'
import { quoteArgv, shellKind } from '../core/terminalManager'
import type { Account, ProviderAdapter } from '../core/types'
import { Panel } from './panel'
import { valid, type HostMessage, type Renderer } from './protocol'
import { PtyHost, shellProfile, terminalEnv } from './ptyHost'
import { initialSize, Session } from './session'
import { reference } from './serializer'

const settings = () => workspace.getConfiguration('agentAccounts.terminal')

function shell() {
  const os = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'osx' : 'linux'
  const config = workspace.getConfiguration('terminal.integrated')
  const name = config.get<string>('defaultProfile.' + os)
  const profiles = config.get<Record<string, Parameters<typeof shellProfile>[1]>>('profiles.' + os)
  const fallback = env.shell || process.env.SHELL || process.env.ComSpec || '/bin/sh'
  return shellProfile(fallback, name ? profiles?.[name] : undefined)
}

function cwd() {
  const file = window.activeTextEditor?.document.uri
  return ((file && workspace.getWorkspaceFolder(file)) ?? workspace.workspaceFolders?.[0])?.uri.fsPath ?? homedir()
}

export class SessionManager {
  private readonly host = new PtyHost(env.appRoot, !!env.remoteName,
    reason => { void window.showWarningMessage(l10n.t('{0}. Chuyển sang terminal VS Code.', l10n.t(reason))) })
  private readonly panel: Panel
  private readonly changed = new ChangeEvent()
  readonly onDidChange = this.changed.subscribe
  private session?: Session
  private last?: string
  private ready = false
  private disposed = false
  private pending = Promise.resolve()
  private readonly stopping = new Set<Promise<void>>()

  constructor(root: Uri, private readonly refresh: (id: string) => void,
    private readonly restart: (id?: string) => void) {
    this.panel = new Panel(root, m => this.receive(m), () => this.closed())
  }

  owns(id: string) { return this.session?.owner === id }

  restore(panel: WebviewPanel, id?: string) {
    if (!this.session) this.last = id
    this.panel.open(panel)
  }

  private post(message: HostMessage) { this.panel.post(message) }

  private ended() {
    this.post({ type: 'ended', label: l10n.t('Phiên đã kết thúc.'), restart: l10n.t('Khởi động lại') })
  }

  private receive(message: unknown) {
    if (this.disposed || !valid(message, this.session?.active)) return
    if (message.type === 'ready') {
      this.ready = true
      if (this.session) this.session.attach()
      else this.ended()
    } else if (message.type === 'restart') {
      if (!this.session) this.restart(this.last)
    } else {
      try { this.session?.receive(message) }
      catch {
        void this.stop().catch(() => this.report())
        this.ended()
      }
    }
  }

  private async confirm() {
    const close = l10n.t('Đóng phiên')
    return await window.showWarningMessage(l10n.t('Đóng phiên Agent Terminal đang chạy?'),
      { modal: true }, close) === close
  }

  private closed() {
    this.ready = false
    const session = this.session
    if (!session || this.disposed) return
    session.detach()
    // VS Code notifies us after disposal. Keep the PTY until the user
    // decides, then rebuild the view from its ring if they cancel.
    this.pending = this.pending.then(async () => {
      if (this.disposed || this.session !== session) return
      const close = await this.confirm()
      if (this.disposed || this.session !== session) return
      if (close) await this.stop()
      else this.panel.open()
    }).catch(() => this.report())
  }

  open(account: Account, adapter: ProviderAdapter, newTab: boolean) {
    const result = this.pending.then(() => this.launch(account, adapter, newTab))
    this.pending = result.then(() => {}, () => {})
    return result
  }

  private async launch(account: Account, adapter: ProviderAdapter, newTab: boolean) {
    if (this.disposed) return true
    if (settings().get<string>('location', 'panel') === 'native') return false
    if (adapter.id !== account.provider) throw new Error('Sai nhà cung cấp')
    if (this.owns(account.id) && !newTab && settings().get('reuseExisting', true)) {
      this.panel.open()
      return true
    }
    if (this.session && !await this.confirm()) return true
    const profile = shell()
    const kind = shellKind(profile.file)
    if (kind === 'unknown') {
      this.host.fallback('Shell cần Shell Integration')
      return false
    }
    await adapter.prepareHome(account)
    const argv = adapter.launchArgs(account)
    const command = quoteArgv(argv, kind)
    const complete = kind === 'posix' || kind === 'fish' ? "; printf '\\033]633;D\\007'" :
      kind === 'powershell' ? '; [Console]::Write([char]27 + "]633;D" + [char]7)' : ''
    const config = settings()
    const lines = config.get<number>('scrollback') ?? workspace.getConfiguration('terminal.integrated').get('scrollback', 1000)
    const renderer = config.get<Renderer>('renderer', 'auto')
    const marker = randomUUID()
    const patch = adapter.env(account, 'shell')
    const options = { ...initialSize, cwd: cwd(), env: terminalEnv({ ...patch, AGENT_ACCOUNTS_PTY: marker }) }
    if (this.disposed) return true
    await this.stop()
    if (this.disposed) return true
    const pty = this.host.spawn(profile, options)
    if (!pty) {
      this.panel.dispose()
      return false
    }
    try {
      this.last = account.id
      this.session = new Session(account.id, pty, marker, ' ' + command + complete,
        Math.min(50000, Math.max(0, Math.floor(lines))), renderer,
        m => {
          if (m.type === 'start') m.reference = reference(account.id)
          this.post(m)
        }, () => {
          void this.stop().catch(() => this.report())
          this.ended()
        }, () => this.refresh(account.id))
      this.panel.open()
      if (this.ready) this.session.attach()
      this.changed.fire()
      return true
    } catch {
      if (this.session) await this.stop()
      else pty.kill()
      this.panel.dispose()
      this.host.fallback('Không mở được panel')
      return false
    }
  }

  private report() { void window.showErrorMessage(l10n.t('Không dọn được toàn bộ tiến trình PTY.')) }

  private async stop() {
    const session = this.session
    this.session = undefined
    if (!session) return
    const done = session.stop()
    this.stopping.add(done)
    this.changed.fire()
    try { await done }
    finally {
      this.stopping.delete(done)
      if (!this.disposed) this.refresh(session.owner)
    }
  }

  async close(id: string) {
    if (this.owns(id)) await this.stop()
    await Promise.all(this.stopping)
    if (this.last === id) {
      this.last = undefined
      this.panel.dispose()
    }
  }

  async dispose() {
    this.disposed = true
    this.panel.dispose()
    this.changed.dispose()
    await Promise.allSettled([this.stop(), ...this.stopping])
  }
}
