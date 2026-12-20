import { randomUUID } from 'node:crypto'
import { sep } from 'node:path'
import { homedir } from 'node:os'
import { env, l10n, window, workspace, type Uri, type WebviewPanel } from 'vscode'
import { ChangeEvent } from '../core/event'
import { quoteArgv, shellKind } from '../core/terminalManager'
import type { Account, ProviderAdapter } from '../core/types'
import { Panel } from './panel'
import { valid, type Frame, type Header, type Renderer, type TabView } from './protocol'
import { PtyHost, shellProfile, terminalEnv } from './ptyHost'
import { initialSize, Session } from './session'
import { afterClose } from './state'
import { sidebarStrings } from '../ui/strings'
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

function concise(dir: string) {
  const home = homedir()
  if (dir === home) return '~'
  if (dir.startsWith(home + sep)) return '~' + dir.slice(home.length)
  const parts = dir.split(sep)
  return parts.length > 3 ? ['…', ...parts.slice(-2)].join(sep) : dir
}

interface Tab {
  key: string
  owner: string
  cwd: string
  session?: Session
  lastFrame?: Frame
  version?: string
  started?: number
  code?: number
}

export interface LaunchOptions { cwd?: string, native?: boolean, replace?: string, exclude?: string }
interface Services {
  account(id: string): Account | undefined
  header(account: Account): Header
  focus(id: string): void
  refresh(id: string): void
  launch(id: string | undefined, options: LaunchOptions): void
  collapsed(): boolean
  remember(collapsed: boolean): void
}

function completion(kind: ReturnType<typeof shellKind>) {
  switch (kind) {
    case 'cmd': return ' & call echo AA_EXIT_%%errorlevel%%_END'
    case 'powershell': return '; [Console]::Write([char]27 + "]633;D;" + $LASTEXITCODE + [char]7)'

    default: return (kind === 'posix' ? '' : '; ') + "printf '\\033]633;D;%d\\007' " + (kind === 'fish' ? '$status' : '$?')
  }
}

export class SessionManager {
  private readonly panel: Panel
  private readonly changed = new ChangeEvent()
  readonly onDidChange = this.changed.subscribe
  private readonly tabs = new Map<string, Tab>()
  private selected?: Tab
  private ready = false
  private disposed = false
  private pending = Promise.resolve()
  private readonly stopping = new Set<Promise<void>>()
  private collapsed: boolean

  constructor(root: Uri, private readonly services: Services,
    private readonly host = new PtyHost(env.appRoot, !!env.remoteName,
      reason => { void window.showWarningMessage(l10n.t('{0}. Chuyển sang terminal VS Code.', l10n.t(reason))) })) {
    this.collapsed = services.collapsed()
    this.panel = new Panel(root, m => this.receive(m), () => this.closed(), () => this.focus())
  }

  count(id: string) { return [...this.tabs.values()].filter(t => t.owner === id && t.session).length }

  restore(panel: WebviewPanel, state: { ids: string[], active: number }) {
    if (this.tabs.size) return this.panel.open(panel)
    for (const owner of state.ids) {
      const key = randomUUID()
      this.tabs.set(key, { key, owner, cwd: cwd() })
    }
    this.selected = [...this.tabs.values()][state.active]
    this.panel.open(panel)
    this.changed.fire()
  }

  private focus() {
    if (this.selected) this.services.focus(this.selected.owner)
  }

  update() {
    if (!this.ready || this.disposed) return
    const tabs: TabView[] = []
    for (const { key, owner, cwd, started, version, session, code } of this.tabs.values()) {
      const account = this.services.account(owner)
      if (account) tabs.push({ tab: key, reference: reference(owner), label: account.label, provider: account.provider,
        cwd, shortCwd: concise(cwd), started, version, code, live: !!session,
        status: code === undefined && session ? 'running' : code && code !== 130 ? 'error' : 'exited' })
    }
    const account = this.selected && this.services.account(this.selected.owner)
    this.panel.post({ type: 'model', tabs, active: this.selected?.key, collapsed: this.collapsed,
      header: account && this.services.header(account) })
  }

  private select(tab?: Tab, reload = false) {
    const old = this.selected
    if (old !== tab) {
      old?.session?.detach()
      // A second launch can win the race with the first webview resize.
      if (old && this.tabs.get(old.key) === old) old.session?.launch()
    }
    this.selected = tab
    this.update()
    if (!this.ready) return
    if (old !== tab || reload) {
      if (tab?.lastFrame) this.panel.post(tab.lastFrame)
      else tab?.session?.attach()
    } else this.panel.post({ type: 'focus' })
    this.focus()
  }

  private receive(m: unknown) {
    const session = this.selected?.session
    if (this.disposed || !valid(m, session?.active, this.tabs)) return
    if (m.type === 'ready') {
      this.ready = true
      this.panel.post({ type: 'init', language: env.language, strings: {
        ...sidebarStrings(), close: l10n.t('Đóng phiên'), change: l10n.t('Đổi tài khoản'),
        restart: l10n.t('Khởi động lại'), native: l10n.t('Mở terminal VS Code'), stop: l10n.t('Dừng'),
        collapse: l10n.t('Thu gọn'), expand: l10n.t('Mở rộng'), running: l10n.t('Đang chạy'),
        exited: l10n.t('Đã kết thúc'), error: l10n.t('Lỗi'), tabs: l10n.t('Các phiên'), shell: l10n.t('Shell đang chạy')
      } })
      return this.select(this.selected, true)
    }
    if (m.type === 'toggle') {
      this.collapsed = !this.collapsed
      this.services.remember(this.collapsed)
      return this.update()
    }
    if (m.type === 'new') return this.services.launch(undefined, {})
    if (!('tab' in m)) return
    const tab = this.tabs.get(m.tab)
    if (!tab) return
    try {
      switch (m.type) {
        case 'select': return this.select(tab)
        case 'close': return this.enqueue(async () => {
          if (this.tabs.get(tab.key) === tab && await this.confirm([tab])) await this.remove([tab])
        })
        case 'restart': return this.services.launch(tab.owner, { cwd: tab.cwd, replace: tab.key })
        case 'native': return this.services.launch(tab.owner, { cwd: tab.cwd, native: true })
        case 'switch': return this.services.launch(undefined, { cwd: tab.cwd, exclude: tab.owner })
        case 'interrupt': return tab.session?.interrupt()
        default: session?.receive(m)
      }
    } catch { this.finish(tab, 1) }
  }

  private async confirm(tabs: Tab[], restart = false) {
    const count = tabs.filter(t => t.session).length
    if (!count || !settings().get('confirmClose', true)) return true
    const close = restart ? l10n.t('Khởi động lại') : l10n.t('Đóng phiên')
    return await window.showWarningMessage(restart ? l10n.t('Khởi động lại phiên Agent Terminal đang chạy?') :
      l10n.t('Đóng {0} phiên Agent Terminal đang chạy?', count),
      { modal: true }, close) === close
  }

  private enqueue(action: () => Promise<void>) {
    this.pending = this.pending.then(action).catch(() => this.report())
  }

  private closed() {
    this.ready = false
    this.selected?.session?.detach()
    if (this.disposed || !this.tabs.size) return
    this.enqueue(async () => {
      if (this.disposed) return
      const all = [...this.tabs.values()]
      const close = await this.confirm(all)
      if (this.disposed) return
      if (close) await this.remove(all)
      else this.panel.open()
    })
  }

  open(account: Account, adapter: ProviderAdapter, newTab: boolean, version: string, options: LaunchOptions = {}) {
    const result = this.pending.then(() => this.launch(account, adapter, newTab, version, options))
    this.pending = result.then(() => {}, () => {})
    return result
  }

  private async launch(account: Account, adapter: ProviderAdapter, newTab: boolean, version: string, options: LaunchOptions) {
    if (this.disposed) return true
    const config = settings()
    if (config.get<string>('location', 'panel') === 'native') return false
    if (adapter.id !== account.provider) throw new Error('Sai nhà cung cấp')
    const reuse = !options.replace && !newTab && config.get('reuseExisting', true)
    const owned = [...this.tabs.values()].reverse().filter(t => t.owner === account.id)
    const preferred = this.selected?.owner === account.id ? this.selected : owned[0]
    const existing = preferred?.session ? preferred : owned.find(t => t.session)
    if (existing && reuse) {
      this.panel.open()
      this.select(existing)
      return true
    }
    const replace = options.replace ? this.tabs.get(options.replace) : reuse ? preferred : undefined
    if (options.replace && replace?.owner !== account.id) return true
    const profile = shell()
    const kind = shellKind(profile.file)
    if (kind === 'unknown') {
      this.host.fallback('Shell cần Shell Integration')
      return false
    }
    await adapter.prepareHome(account)
    const cli = quoteArgv(adapter.launchArgs(account), kind)
    // Bash aborts a plain command list on foreground SIGINT. An if condition
    // explicitly handles that failure and preserves the actual exit code.
    const command = ' ' + (kind === 'posix'
      ? `if ${cli}; then ${completion(kind)}; else ${completion(kind)}; fi` : cli + completion(kind))
    const lines = config.get<number>('scrollback') ?? workspace.getConfiguration('terminal.integrated').get('scrollback', 1000)
    const marker = randomUUID()
    const patch = adapter.env(account, 'shell')
    const dir = options.cwd ?? replace?.cwd ?? cwd()
    if (replace) {
      if (!await this.confirm([replace], true)) return true
      await this.stop(replace)
      this.update()
    }
    if (this.disposed) return true
    const pty = this.host.spawn(profile, { ...initialSize, cwd: dir, env: terminalEnv({ ...patch, AGENT_ACCOUNTS_PTY: marker }) })
    if (!pty) return false
    const key = replace?.key ?? randomUUID()
    const tab: Tab = { key, owner: account.id, cwd: dir, version, started: Date.now() }
    try {
      tab.session = new Session(key, pty, marker, command,
        Math.min(50000, Math.max(0, Math.floor(lines))), config.get<Renderer>('renderer', 'auto'),
        m => this.panel.post(m), code => this.finish(tab, code), code => {
          tab.code = code
          this.services.refresh(tab.owner)
          this.update()
        })
      this.panel.open()
      this.tabs.set(key, tab)
      this.select(tab)
      this.changed.fire()
      return true
    } catch {
      if (tab.session) await this.stop(tab)
      else pty.kill()
      this.tabs.delete(key)
      this.select([...this.tabs.values()].at(-1))
      this.host.fallback('Không mở được panel')
      return false
    }
  }

  private report() { void window.showErrorMessage(l10n.t('Không dọn được toàn bộ tiến trình PTY.')) }

  private finish(tab: Tab, code: number) {
    if (this.tabs.get(tab.key) !== tab) return
    tab.code ??= code
    void this.stop(tab, frame => {
      if (this.disposed || this.tabs.get(tab.key) !== tab) return
      tab.lastFrame = frame
      if (this.ready && this.selected === tab) this.panel.post(frame)
    }).catch(() => this.report())
    this.update()
  }

  private async stop(tab: Tab, save?: (frame: Frame) => void) {
    const session = tab.session
    tab.session = undefined
    if (!session) return
    this.changed.fire()
    const done = session.stop(save)
    this.stopping.add(done)
    try { await done }
    finally {
      this.stopping.delete(done)
      if (!this.disposed) this.services.refresh(tab.owner)
    }
  }

  private async remove(tabs: Tab[]) {
    const next = afterClose([...this.tabs.keys()], this.selected?.key, new Set(tabs.map(t => t.key)))
    for (const tab of tabs) this.tabs.delete(tab.key)
    this.select(next ? this.tabs.get(next) : undefined)
    this.changed.fire()
    if (!this.tabs.size) this.panel.dispose()
    await Promise.all(tabs.map(t => this.stop(t)))
  }

  async close(id: string) {
    const done = this.pending.then(async () => {
      const owned = [...this.tabs.values()].filter(t => t.owner === id)
      if (owned.length) await this.remove(owned)
      await Promise.all(this.stopping)
    })
    this.pending = done.catch(() => this.report())
    await done
  }

  async dispose() {
    this.disposed = true
    this.panel.dispose()
    this.changed.dispose()
    await Promise.allSettled([...this.tabs.values()].map(t => this.stop(t)).concat([...this.stopping]))
    this.tabs.clear()
  }
}
