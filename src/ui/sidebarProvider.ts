import { randomBytes } from 'node:crypto'
import { commands, Uri, l10n, type WebviewView, type WebviewViewProvider } from 'vscode'
import { validate, type ClientMessage, type HostMessage, type StateMessage } from './protocol'
import { sidebarStrings } from './strings'

export class SidebarProvider implements WebviewViewProvider {
  private view?: WebviewView
  constructor(private readonly root: Uri, private readonly warnings: string[], private readonly failure?: string,
    private readonly state?: () => StateMessage, private readonly action?: (message: ClientMessage) => void) {}

  update() {
    if (this.view?.visible && this.state) void this.view.webview.postMessage(this.state())
  }

  resolveWebviewView(view: WebviewView) {
    this.view = view
    const { webview } = view
    const focus = (value: boolean) => {
      if (this.state && this.view === view) void commands.executeCommand('setContext', 'agentAccounts.sidebarFocused', value)
    }
    focus(false)
    const visibility = view.onDidChangeVisibility(() => {
      if (!view.visible) focus(false)
      this.update()
    })
    const listener = webview.onDidReceiveMessage((message: unknown) => {
      if (!this.state || !validate(message, this.state())) return
      if (message.type === 'focus') return focus(view.visible && message.focused)
      if (message.type === 'ready') {
        const strings = sidebarStrings()
        void webview.postMessage({ type: 'init', strings, language: strings.relativeLanguage } satisfies HostMessage)
        this.update()
      } else this.action?.(message)
    })
    view.onDidDispose(() => {
      focus(false)
      listener.dispose()
      visibility.dispose()
      if (this.view === view) this.view = undefined
    })
    const dist = Uri.joinPath(this.root, 'dist', 'webview')
    webview.options = { enableScripts: !this.failure, localResourceRoots: [dist, Uri.joinPath(this.root, 'media')] }
    const resource = (file: string) => webview.asWebviewUri(Uri.joinPath(dist, file))
    const nonce = randomBytes(24).toString('base64')
    const source = webview.cspSource
    const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    const empty = escape(this.failure ?? l10n.t('Loading…'))
    webview.html = `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${source}; style-src ${source}; font-src ${source}; script-src 'nonce-${nonce}';">
<link rel="stylesheet" href="${resource('main.css')}">
</head><body>${this.warnings.length ? `<p role="status">${l10n.t("Inherited environment variables detected")} — ${escape(this.warnings.join(", "))}</p>` : ""}<div id="root">${empty}</div>
${this.failure ? '' : `<script nonce="${nonce}" src="${resource('main.js')}"></script>`}</body></html>`
  }
}
