import { randomBytes, randomUUID } from 'node:crypto'
import { l10n, Uri, ViewColumn, window, workspace, type WebviewPanel } from 'vscode'
import { displayText } from '../preview'
import { validate, type HostMessage, type UiMessage } from '../protocol'
import type { Session } from '../session'
import { chatStrings } from '../strings'
import { diagramAsset } from './diagramAsset'
import { maxComments, type PlanComment } from './protocol'

interface Shown { part: string; id: string; session: Session }

/** Shows a plan in an editor tab, where the user can comment on any part of it. */
export class Plans {
  private panel?: WebviewPanel
  private shown?: Shown
  private readonly comments = new Map<string, PlanComment[]>()
  private readonly opened = new Set<string>()

  constructor(private readonly root: Uri, private readonly post: (message: HostMessage) => void,
    private readonly receive: (m: UiMessage, session: Session) => void) {}

  private key(part: string, id: string) { return part + ':' + id }

  /** The plan still waits for an answer. */
  private waits({ session, id }: Shown) {
    const item = session.model.items[Number(id)]
    return !session.lifetime.signal.aborted && item?.kind === 'permission' && item.resolved === undefined
  }

  /** The conversation of this part has ended. */
  closed(part: string) {
    for (const key of this.comments.keys()) if (key.startsWith(part + ':')) this.comments.delete(key)
    if (this.shown?.part === part) this.send()
  }

  /** Follows a changed item: a new plan opens on its own, and an answered one no longer takes comments. */
  changed(part: string, session: Session, index: number, looking: boolean) {
    const item = session.model.items[index]
    if (item?.kind !== 'permission' || item.plan === undefined) return
    const key = this.key(part, item.id)
    if (item.resolved === undefined) {
      if (!looking || this.opened.has(key)) return
      this.opened.add(key)
      this.open(part, session, item.id)
    } else {
      this.comments.delete(key)
      if (this.shown && this.key(this.shown.part, this.shown.id) === key) this.send()
    }
  }

  open(part: string, session: Session, id: string) {
    // The row of a plan opens the request that belongs to it, because that one takes the comments.
    for (const item of session.model.items) if (item.kind === 'permission' && item.tool === id && item.plan !== undefined) id = item.id
    if (!session.model.plans.has(Number(id))) return
    this.shown = { part, id, session }
    const item = session.model.items[Number(id)]
    const title = l10n.t('Plan: {0}', (item && 'plan' in item && item.plan) || l10n.t('Untitled'))
    if (!this.panel) {
      const dist = Uri.joinPath(this.root, 'dist', 'webview')
      const panel = this.panel = window.createWebviewPanel('agentAccounts.plan', title, { viewColumn: ViewColumn.One, preserveFocus: true },
        // The page keeps the commented ranges.
        { enableScripts: true, localResourceRoots: [dist], retainContextWhenHidden: true })
      panel.onDidDispose(() => { this.panel = this.shown = undefined })
      const { webview } = panel
      const nonce = randomBytes(24).toString('base64')
      let diagram: Promise<string> | undefined
      webview.onDidReceiveMessage((m: unknown) => {
        if (!workspace.isTrusted || !validate(m)) return
        if (m.type === 'ready') return this.send()
        if (m.type === 'diagram:load') {
          const { request } = m
          return void (diagram ??= diagramAsset(dist, nonce)).then(data => webview.postMessage({ type: 'diagram:asset', request, data } satisfies HostMessage))
        }
        const { shown } = this
        if (!shown || !('tab' in m) || m.tab !== shown.part) return
        if (m.type === 'comment' || m.type === 'uncomment') return this.change(m)
        // Pictures of the workspace belong to the chat, which knows who may read them.
        if (m.type === 'image') return void webview.postMessage({ type: 'image', tab: m.tab, request: m.request } satisfies HostMessage)
        if (m.type === 'link' || m.type === 'openImage' || m.type === 'copy' || m.type === 'insert') this.receive(m, shown.session)
      })
      const resource = (name: string) => webview.asWebviewUri(Uri.joinPath(dist, name))
      webview.html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'nonce-${nonce}'; font-src ${webview.cspSource}; img-src ${webview.cspSource} data:; frame-src blob:; script-src 'nonce-${nonce}'">
<link rel="stylesheet" href="${resource('plan.css')}"></head>
<body class="plan-page"><script nonce="${nonce}" src="${resource('plan.js')}"></script></body></html>`
    } else {
      this.panel.title = title
      this.panel.reveal(undefined, true)
      this.send()
    }
  }

  change(m: Extract<UiMessage, { type: 'comment' | 'uncomment' }>) {
    const key = this.key(m.tab, m.id)
    const list = this.comments.get(key) ?? []
    if (m.type === 'comment') {
      if (!this.shown || this.key(this.shown.part, this.shown.id) !== key || !this.waits(this.shown) || list.length >= maxComments) return
      this.comments.set(key, [...list, { id: randomUUID(), quote: m.quote, text: m.text }])
    } else this.comments.set(key, list.filter(c => c.id !== m.comment))
    this.tell(m.tab, m.id)
    this.send()
  }

  private tell(tab: string, id: string) {
    this.post({ type: 'comments', tab, id, comments: this.comments.get(this.key(tab, id)) ?? [] })
  }

  /** A reloaded chat has lost the comments. */
  resend() {
    for (const [key, list] of this.comments) if (list.length) this.tell(...key.split(':') as [string, string])
  }

  /** The comments as one message for the agent. */
  feedback(tab: string, id: string) {
    return (this.comments.get(this.key(tab, id)) ?? []).map(({ quote, text }) => quote.split('\n').map(line => '> ' + line).join('\n') + '\n\n' + text).join('\n\n')
  }

  private send() {
    if (!this.panel || !this.shown) return
    const { part, id, session } = this.shown
    void this.panel.webview.postMessage({ type: 'plan', tab: part, id, text: displayText(session.model.plans.get(Number(id)) ?? ''),
      open: this.waits(this.shown), comments: this.comments.get(this.key(part, id)) ?? [], strings: chatStrings() } satisfies HostMessage)
  }

  dispose() { this.panel?.dispose() }
}
