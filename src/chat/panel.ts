import { randomBytes, randomUUID } from 'node:crypto'
import { l10n, Uri, ViewColumn, window, workspace, type ExtensionContext, type WebviewPanel } from 'vscode'
import { providerNames, type Account, type ProviderAdapter, type ProviderId } from '../core/types'
import { launchSpec } from './agents'
import { display, PatchQueue, project } from './patch'
import { validate, type HostMessage } from './protocol'
import { owner, Serializer, viewType } from './serializer'
import { Session } from './session'
import { chatStrings } from './strings'
import { canResume, type Resume } from '../core/terminalManager'
import { openLink } from '../core/openLink'
import { folders } from './workspace'

interface Entry { account: Account; session: Session }

export class ChatPanel {
  private panel?: WebviewPanel
  private active = ''
  private readonly entries = new Map<string, Entry>()
  private readonly closing = new Map<Promise<void>, string>()
  private readonly queue = new PatchQueue(batch => this.send(batch))
  private readonly serializer: Serializer
  private disposed = false

  constructor(private readonly context: ExtensionContext, private readonly accounts: () => Account[],
    private readonly providers: ReadonlyMap<ProviderId, ProviderAdapter>, private readonly trace: (line: string) => void,
    private readonly terminal: (id: string, resume?: Resume) => void) {
    this.serializer = new Serializer(context.workspaceState)
    context.subscriptions.push(this.serializer.register(accounts, (panel, records, active) => {
      if (this.disposed || this.panel) return panel.dispose()
      this.attach(panel)
      for (const r of records) this.add(r.account, r.cwd, r.id, r.sessionId)
      this.active = active
    }))
  }

  async open(id?: string) {
    const file = window.activeTextEditor?.document.uri
    const cwd = (file && workspace.getWorkspaceFolder(file)?.uri.fsPath) ?? folders()[0]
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
    const account = this.accounts().find(a => a.id === selected)
    if (!account || this.disposed || !folders().includes(cwd)) return
    if (this.panel) this.panel.reveal(this.panel.viewColumn)
    else this.attach(window.createWebviewPanel(viewType, 'Agent Chat', ViewColumn.Beside))
    this.add(account, cwd, randomUUID())
  }

  private add(account: Account, cwd: string, id: string, load?: string) {
    const adapter = this.providers.get(account.provider)
    if (!adapter) return
    const session = new Session(cwd, index => {
      if (this.entries.has(id)) this.queue.schedule(id, index)
    }, this.trace)
    this.entries.set(id, { account, session })
    this.active = id
    session.start(launchSpec(this.context.extensionPath, account, adapter, session.lifetime.signal), load)
    this.queue.schedule()
  }

  private attach(panel: WebviewPanel) {
    this.panel = panel
    const web = panel.webview
    const dist = Uri.joinPath(this.context.extensionUri, 'dist', 'webview')
    web.options = { enableScripts: true, localResourceRoots: [dist] }
    const listener = web.onDidReceiveMessage((m: unknown) => {
      if (this.panel !== panel || !workspace.isTrusted || !validate(m)) return
      if (m.type === 'ready') return this.send()
      if (m.type === 'new') return void this.open()
      if (!('tab' in m)) return
      const entry = this.entries.get(m.tab)
      if (!entry) return
      if (m.type === 'select') { this.active = m.tab; this.queue.schedule(); return }
      if (m.type === 'close') return void this.remove(m.tab)
      if (m.tab !== this.active) return
      const { session } = entry
      switch (m.type) {
        case 'prompt': return void session.prompt(m.text)
        case 'enqueue': return session.enqueue(m.text)
        case 'login': case 'resume': {
          const { account } = entry
          const { sessionId, cwd } = session
          if (!folders().includes(cwd)) return
          if (m.type === 'login') {
            if (session.status !== 'failed' || session.model.items.at(-1)?.kind !== 'auth') return
          } else if (session.status !== 'idle' || !canResume(account.provider, sessionId)) return
          return void this.remove(m.tab).then(() => {
            if (!this.disposed && workspace.isTrusted && folders().includes(cwd) &&
                this.accounts().some(a => owner(a) === owner(account))) {
              this.terminal(account.id, m.type === 'resume' && sessionId ? { sessionId, cwd } : undefined)
            }
          })
        }
        case 'cancel': return void session.cancel()
        case 'permission': return void session.choose(m.id, m.option, async () => {
          const allow = l10n.t('Luôn cho phép')
          const warning = l10n.t('Quyết định này có thể thay đổi quy tắc chạy lệnh cho cả những phiên sau. Tiếp tục?')
          return await window.showWarningMessage(warning, { modal: true }, allow) === allow &&
            workspace.isTrusted && this.active === m.tab && this.entries.get(m.tab) === entry
        })
        case 'link': return void openLink(m.value, session.cwd, folders()).catch(() => {
          void window.showWarningMessage(l10n.t('Đường dẫn không hợp lệ hoặc ngoài workspace.'))
        })
      }
    })
    panel.onDidDispose(() => {
      listener.dispose()
      if (this.panel === panel) {
        this.panel = undefined
        this.clear()
      }
    })
    const resource = (name: string) => web.asWebviewUri(Uri.joinPath(dist, name))
    const nonce = randomBytes(24).toString('base64')
    web.html = `<!doctype html><html lang="vi"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${web.cspSource}; script-src 'nonce-${nonce}'">
<link rel="stylesheet" href="${resource('chat.css')}"></head>
<body><script nonce="${nonce}" src="${resource('chat.js')}"></script></body></html>`
  }

  private send(batch?: Map<string, Set<number>>) {
    if (!this.panel) return
    const entries = [...this.entries]
    const tabs = entries.map(([id, { account, session }]) => ({
      id, status: session.status, readOnly: account.provider === 'codex', queued: session.hasQueuedPrompt,
      canResume: session.status === 'idle' && canResume(account.provider, session.sessionId),
      label: providerNames[account.provider] + ' · ' + display(account.label)
    }))
    const patches = entries.flatMap(([tab, { session }]) => {
      const changes = batch?.get(tab)
      if (batch && !changes) return []
      const all = session.model.items
      const items = changes ? [...changes].map(i => all[i]) : all
      return [{ tab, items: items.map(item => project(item, session.cwd)) }]
    })
    this.serializer.save(entries.flatMap(([id, { account, session }]) => session.sessionId ?
      [{ id, owner: owner(account), cwd: session.cwd, sessionId: session.sessionId }] : []))
    const payload = { tabs, patches, active: this.active }
    const message: HostMessage = batch ? { type: 'patch', ...payload } : { type: 'snapshot', ...payload, strings: chatStrings() }
    void this.panel.webview.postMessage(message)
  }

  private async remove(id: string) {
    const entry = this.entries.get(id)
    if (!entry) return
    this.entries.delete(id)
    const task = entry.session.dispose()
    this.closing.set(task, entry.account.id)
    void task.finally(() => this.closing.delete(task))
    if (this.active === id) this.active = [...this.entries.keys()].at(-1) ?? ''
    if (this.panel) {
      if (!this.entries.size) this.panel.dispose()
      else this.queue.schedule()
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
    this.disposed = true
    this.panel = undefined
    this.clear()
    await Promise.all(this.closing.keys())
  }
}
