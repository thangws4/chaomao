import { randomBytes } from 'node:crypto'
import { Uri, ViewColumn, window, type WebviewPanel } from 'vscode'
import type { HostMessage } from './protocol'

export const viewType = 'agentAccounts.terminal'

export class Panel {
  private panel?: WebviewPanel

  constructor(private readonly root: Uri, private readonly receive: (m: unknown) => void,
    private readonly closed: () => void, private readonly focused: () => void) {}

  open(restored?: WebviewPanel) {
    if (this.panel) {
      if (restored) restored.dispose()
      this.panel.reveal(this.panel.viewColumn)
      this.post({ type: 'focus' })
      return
    }
    const dist = Uri.joinPath(this.root, 'dist', 'webview')
    const media = Uri.joinPath(this.root, 'media')
    const options = { enableScripts: true, localResourceRoots: [dist, media] }
    const panel = this.panel = restored ?? window.createWebviewPanel(viewType, 'Agent Terminal',
      ViewColumn.Beside, { ...options, retainContextWhenHidden: true })
    const web = panel.webview
    web.options = options
    panel.iconPath = Uri.joinPath(media, 'accounts.svg')
    const message = web.onDidReceiveMessage(this.receive)
    const state = panel.onDidChangeViewState(() => {
      if (panel.active) {
        this.post({ type: 'focus' })
        this.focused()
      }
    })
    panel.onDidDispose(() => {
      message.dispose()
      state.dispose()
      this.panel = undefined
      this.closed()
    })
    const resource = (file: string) => web.asWebviewUri(Uri.joinPath(dist, file))
    const nonce = randomBytes(24).toString('base64')
    web.html = `<!doctype html><html lang="vi"><head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${web.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}'">
<link rel="stylesheet" href="${resource('terminal.css')}"></head>
<body><div id="bar"></div><main id="terminal"></main><div id="bottom"></div>
<script nonce="${nonce}" src="${resource('terminal.js')}"></script></body></html>`
  }

  post(message: HostMessage) {
    void this.panel?.webview.postMessage(message).then(undefined, () => { /* disposed in transit */ })
  }

  dispose() { this.panel?.dispose() }
}
