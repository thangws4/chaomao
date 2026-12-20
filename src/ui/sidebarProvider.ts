import { randomBytes } from 'node:crypto'
import { Uri, l10n, type WebviewView, type WebviewViewProvider } from 'vscode'

export class SidebarProvider implements WebviewViewProvider {
  constructor(private readonly root: Uri, private readonly warnings: string[], private readonly failure?: string) {}

  resolveWebviewView({ webview }: WebviewView) {
    const dist = Uri.joinPath(this.root, 'dist', 'webview')
    webview.options = {
      enableScripts: true,
      localResourceRoots: [dist, Uri.joinPath(this.root, 'media')]
    }
    const resource = (file: string) => webview.asWebviewUri(Uri.joinPath(dist, file))
    const nonce = randomBytes(24).toString('base64')
    const source = webview.cspSource
    const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    const empty = escape(this.failure ?? l10n.t('Chưa có tài khoản'))
    webview.html = `<!doctype html>
<html lang="vi"><head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${source}; font-src ${source}; script-src 'nonce-${nonce}';">
<link rel="stylesheet" href="${resource('main.css')}">
</head><body>${this.warnings.length ? `<p role="status">${l10n.t("Phát hiện biến môi trường kế thừa")} — ${escape(this.warnings.join(", "))}</p>` : ""}<div id="root">${empty}</div>
<script nonce="${nonce}" src="${resource('main.js')}"></script></body></html>`
  }
}
