import { randomBytes, randomUUID } from 'node:crypto'
import { commands, l10n, Uri, window, workspace, type ExtensionContext, type WebviewView, type WebviewViewProvider } from 'vscode'
import { providerNames, type Account, type ProviderAdapter, type ProviderId } from '../core/types'
import { ChangeEvent } from '../core/event'
import { launchSpec } from './agents'
import { displayText } from './preview'
import { display, PatchQueue, project, projectHeader } from './patch'
import { validate, type HostMessage, type TabUsage } from './protocol'
import { ChatTabs, owner } from './tabs'
import { Session } from './session'
import { chatStrings } from './strings'
import { canResume, type Resume } from '../core/terminalManager'
import { ChatUi } from './ui'
import { folders } from './workspace'

interface Entry { account: Account; session: Session }

export const chatViewId = 'agentAccounts.chatView'

export class ChatView implements WebviewViewProvider {
  private readonly activity = new ChangeEvent()
  private readonly turns = new ChangeEvent<string>()
  readonly onActivity = this.activity.subscribe
  readonly onTurnEnded = this.turns.subscribe

  private view?: WebviewView
  private readonly ui = new ChatUi(message => { void this.view?.webview.postMessage(message) })
  private editorTab?: string
  private ready = false
  private selection?: { tab: string; text: string }
  private active = ''
  private readonly entries = new Map<string, Entry>()
  private readonly closing = new Map<Promise<void>, string>()
  private readonly queue = new PatchQueue(batch => this.send(batch))
  private readonly tabs: ChatTabs
  private restored = false
  private disposed = false

  constructor(private readonly context: ExtensionContext, private readonly accounts: () => Account[],
    private readonly providers: ReadonlyMap<ProviderId, ProviderAdapter>, private readonly trace: (line: string) => void,
    private readonly terminal: (id: string, resume?: Resume) => void,
    private readonly usage: (id: string) => TabUsage,
    private readonly report: (id: string, usage: TabUsage) => void) {
    this.tabs = new ChatTabs(context.workspaceState)
  }

  private restore() {
    if (this.restored || this.disposed || !workspace.isTrusted) return
    this.restored = true
    const { tabs, active } = this.tabs.restore(this.accounts(), folders())
    for (const r of tabs) this.add(r.account, r.cwd, r.id, r.sessionId)
    if (this.entries.has(active)) this.active = active
  }

  private async focus() {
    await commands.executeCommand(chatViewId + '.focus')
    // VS Code may finish the focus command before resolving the webview.
    this.restore()
  }

  async resume() {
    if (!workspace.isTrusted) return
    await this.focus()
    await this.terminalAction('resume')
  }

  isRunning(accountId: string) {
    for (const { account, session } of this.entries.values()) {
      if (account.id === accountId && session.running) return true
    }
    return false
  }

  refresh() {
    if (this.view) this.queue.schedule()
  }

  async sendSelection() {
    const editor = window.activeTextEditor
    if (!workspace.isTrusted || !editor || editor.selection.isEmpty) return
    const text = editor.document.getText(editor.selection)
    if (text.length > 100000) return void window.showWarningMessage(l10n.t('Vùng chọn quá dài.'))
    await this.focus()
    if (!this.active) {
      if (!await this.open()) return
      // Publish the new tab before its selection, even if the patch timer has not fired.
      this.send(new Map())
    }
    if (!this.active || this.disposed || !workspace.isTrusted) return
    this.selection = { tab: this.active, text: displayText(text) }
    this.flushSelection()
  }

  private flushSelection() {
    if (!this.ready || !this.view?.visible || !this.selection) return
    const message: HostMessage = { type: 'selection', ...this.selection }
    this.selection = undefined
    void this.view.webview.postMessage(message)
  }

  async open(id?: string, preferredCwd?: string) {
    const file = window.activeTextEditor?.document.uri
    const cwd = preferredCwd ?? (file && workspace.getWorkspaceFolder(file)?.uri.fsPath) ?? folders()[0]
    if (!workspace.isTrusted || !cwd || !folders().includes(cwd)) {
      void window.showWarningMessage(l10n.t('Hãy mở một thư mục tin cậy để trò chuyện.'))
      return
    }
    const choices = this.accounts().map(a => ({ label: a.label, description: providerNames[a.provider], id: a.id }))
    if (!choices.length) {
      void window.showInformationMessage(l10n.t('Thêm tài khoản ở thanh bên trước khi mở chat.'))
      return
    }
    const selected = id ?? (await window.showQuickPick(choices, { title: l10n.t('Mở trò chuyện') }))?.id
    if (!selected || this.disposed || !workspace.isTrusted) return
    await this.focus()
    const account = this.accounts().find(a => a.id === selected)
    if (!account || this.disposed || !workspace.isTrusted || !folders().includes(cwd)) return
    this.add(account, cwd, randomUUID())
    return true
  }

  private add(account: Account, cwd: string, id: string, load?: string) {
    const adapter = this.providers.get(account.provider)
    if (!adapter) return
    let running = false
    const session = new Session(cwd, index => {
      if (!this.entries.has(id)) return
      this.queue.schedule(id, index)
      if (running !== session.running) {
        running = session.running
        this.activity.fire()
      }
    }, this.trace, value => {
      if (this.entries.has(id)) this.report(account.id, value)
    }, () => this.turns.fire(account.id))
    this.entries.set(id, { account, session })
    this.active = id
    session.start(launchSpec(this.context.extensionPath, account, adapter, session.lifetime.signal), load)
    this.queue.schedule()
  }

  private async terminalAction(action: 'login' | 'resume') {
    const tab = this.active
    const entry = this.entries.get(tab)
    if (!workspace.isTrusted || !entry) return
    const { account, session } = entry
    const { sessionId, cwd } = session
    if (!folders().includes(cwd)) return
    if (action === 'login') {
      if (session.status !== 'failed' || session.model.items.at(-1)?.kind !== 'auth') return
    } else if (session.status !== 'idle' || !canResume(account.provider, sessionId)) return
    await this.remove(tab)
    if (!this.disposed && workspace.isTrusted && folders().includes(cwd) &&
        this.accounts().some(a => owner(a) === owner(account))) {
      this.terminal(account.id, action === 'resume' && sessionId ? { sessionId, cwd } : undefined)
    }
  }

  private visibility(visible: boolean) {
    void commands.executeCommand('setContext', 'agentAccounts.chatVisible', visible)
    if (!visible) this.focused(false)
  }

  private focused(value: boolean) {
    void commands.executeCommand('setContext', 'agentAccounts.chatFocused', value)
  }

  resolveWebviewView(view: WebviewView) {
    if (this.disposed || !workspace.isTrusted) return
    this.restore()
    this.ready = false
    this.view = view
    this.focused(false)
    this.visibility(view.visible)
    const web = view.webview
    const dist = Uri.joinPath(this.context.extensionUri, 'dist', 'webview')
    web.options = { enableScripts: true, localResourceRoots: [dist] }
    const editor = () => {
      const current = this.entries.get(this.active)
      if (current && this.ready && workspace.isTrusted) this.ui.editor(this.active, current.session.cwd)
    }
    const subscriptions = [
      window.onDidChangeActiveTextEditor(editor),
      window.onDidChangeTextEditorSelection(editor),
      workspace.onDidChangeConfiguration(event => {
        if (event.affectsConfiguration('agentAccounts.chat')) { this.ui.settings(); editor() }
      })
    ]
    const listener = web.onDidReceiveMessage((m: unknown) => {
      if (this.view !== view) return
      if (!workspace.isTrusted || !validate(m)) {
        // Even a rejected message must release the draft lock for a known tab.
        if (m && typeof m === 'object' && 'type' in m && (m.type === 'prompt' || m.type === 'enqueue') &&
            'tab' in m && typeof m.tab === 'string' && this.entries.has(m.tab)) {
          void web.postMessage({ type: 'submitted', tab: m.tab, accepted: false })
        }
        return
      }
      if (m.type === 'focus') return this.focused(view.visible && m.focused)
      if (m.type === 'ready') {
        this.ready = true
        this.send()
        this.ui.settings()
        this.flushSelection()
        return
      }
      if (m.type === 'new') return void this.open(undefined, this.entries.get(this.active)?.session.cwd)
      if (!('tab' in m)) return
      const entry = this.entries.get(m.tab)
      if (m.type === 'prompt' || m.type === 'enqueue') {
        if (!entry || !folders().includes(entry.session.cwd)) {
          return void web.postMessage({ type: 'submitted', tab: m.tab, accepted: false })
        }
        return void this.ui.submit(entry.session, m)
      }
      if (!entry) return
      if (m.type === 'select') { this.active = m.tab; this.save(); this.queue.schedule(); return }
      if (m.type === 'close') return void this.remove(m.tab)
      const { session, account } = entry
      if (!folders().includes(session.cwd)) return
      if (m.tab !== this.active) return
      switch (m.type) {
        case 'login': case 'resume': return void this.terminalAction(m.type)
        case 'setMode': case 'setOption': return void session.configure(m)
        case 'cancel': return void session.cancel()
        case 'permission': return void session.choose(m.id, m.option, async () => {
          const allow = l10n.t('Luôn cho phép')
          const warning = l10n.t('CLI có thể ghi nhớ quyền này cho phiên hiện tại hoặc thay đổi quy tắc cho các phiên sau. Tiếp tục?')
          return await window.showWarningMessage(warning, { modal: true }, allow) === allow &&
            workspace.isTrusted && this.active === m.tab && this.entries.get(m.tab) === entry
        })
        default: {
          const saved = [...this.entries.values()].filter(e => owner(e.account) === owner(account) && e.session.cwd === session.cwd)
            .flatMap(e => e.session.sessionId ? [e.session.sessionId] : [])
          return void this.ui.receive(m, session, saved, id => {
            const existing = [...this.entries].find(([, e]) => owner(e.account) === owner(account) &&
              e.session.cwd === session.cwd && e.session.sessionId === id)
            if (existing) { this.active = existing[0]; this.refresh() }
            else this.add(account, session.cwd, randomUUID(), id)
          })
        }
      }
    })
    const visibility = view.onDidChangeVisibility(() => {
      if (this.view !== view) return
      this.visibility(view.visible)
      this.flushSelection()
    })
    view.onDidDispose(() => {
      visibility.dispose()
      for (const subscription of subscriptions) subscription.dispose()
      listener.dispose()
      if (this.view === view) {
        this.visibility(false)
        this.ready = false
        this.view = undefined
      }
    })
    const resource = (name: string) => web.asWebviewUri(Uri.joinPath(dist, name))
    const nonce = randomBytes(24).toString('base64')
    web.html = `<!doctype html><html lang="vi"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${web.cspSource}; font-src ${web.cspSource}; img-src ${web.cspSource} data:; script-src 'nonce-${nonce}'">
<link rel="stylesheet" href="${resource('chat.css')}"></head>
<body><script nonce="${nonce}" src="${resource('chat.js')}"></script></body></html>`
  }

  private save() {
    if (!this.restored || this.disposed) return
    this.tabs.save([...this.entries].flatMap(([id, { account, session }]) => session.sessionId ?
      [{ id, owner: owner(account), cwd: session.cwd, sessionId: session.sessionId }] : []), this.active)
  }

  private send(batch?: Map<string, Set<number>>) {
    this.save()
    if (!this.ready || !this.view) return
    const entries = [...this.entries]
    const roots = folders()
    const tabs = entries.map(([id, { account, session }]) => ({
      header: projectHeader({ ...session.header, ...this.usage(account.id), account: account.label, provider: account.provider }),
      id, status: session.status, readOnly: account.provider === 'codex', queued: session.hasQueuedPrompt,
      canResume: session.status === 'idle' && canResume(account.provider, session.sessionId),
      label: providerNames[account.provider] + ' · ' + display(account.label)
    }))
    const patches = entries.flatMap(([tab, { session }]) => {
      const changes = batch?.get(tab)
      if (batch && !changes) return []
      const all = session.model.items
      const items = changes ? [...changes].map(i => all[i]) : all
      return [{ tab, items: items.map(item => project(item, session.cwd, roots)) }]
    })
    const payload = { tabs, patches, active: this.active }
    const message: HostMessage = batch ? { type: 'patch', ...payload } : { type: 'snapshot', ...payload, strings: chatStrings() }
    void this.view.webview.postMessage(message)
    if (!batch || this.editorTab !== this.active) {
      this.editorTab = this.active
      const current = this.entries.get(this.active)
      if (current) this.ui.editor(this.active, current.session.cwd)
    }
  }

  private async remove(id: string) {
    const entry = this.entries.get(id)
    if (!entry) return
    this.entries.delete(id)
    if (entry.session.running) this.activity.fire()
    const task = entry.session.dispose()
    this.closing.set(task, entry.account.id)
    void task.finally(() => this.closing.delete(task))
    if (this.active === id) this.active = [...this.entries.keys()].at(-1) ?? ''
    if (this.selection?.tab === id) this.selection = undefined
    if (!this.disposed) {
      this.save()
      this.queue.schedule()
    }
    await task
  }

  async closeAccount(account: string) {
    for (const [id, entry] of this.entries) if (entry.account.id === account) this.remove(id)
    await Promise.all([...this.closing].filter(([, owner]) => owner === account).map(([task]) => task))
  }

  private clear() {
    this.queue.dispose()
    for (const id of this.entries.keys()) this.remove(id)
  }

  async dispose() {
    if (!this.disposed) { this.save(); this.ui.dispose() }
    this.activity.dispose()
    this.turns.dispose()
    if (this.view) this.visibility(false)
    this.disposed = true
    this.view = undefined
    this.clear()
    await Promise.all(this.closing.keys())
  }
}
