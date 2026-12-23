import { randomBytes, randomUUID } from 'node:crypto'
import { Uri, type WebviewPanel, type WebviewView } from 'vscode'
import { validate } from '../protocol'
import { chatStrings } from '../strings'

export type ChatHost = Pick<WebviewView, 'webview' | 'visible' | 'onDidChangeVisibility'>

// Each attachment gets its own identity, even when returning to the same side bar.
export function sideHost(view: WebviewView): ChatHost {
  return { webview: view.webview, get visible() { return view.visible }, onDidChangeVisibility: view.onDidChangeVisibility }
}

export function panelHost(panel: WebviewPanel): ChatHost {
  return { webview: panel.webview, get visible() { return panel.visible },
    onDidChangeVisibility: listener => panel.onDidChangeViewState(() => listener()) }
}

export function placeholder({ webview: web }: WebviewView, dist: Uri, move: () => void) {
  const nonce = randomBytes(24).toString('base64')
  const tab = randomUUID()
  const { away, moveHere } = chatStrings()
  const css = web.asWebviewUri(Uri.joinPath(dist, 'chat.css'))
  web.options = { enableScripts: true, localResourceRoots: [dist] }
  const listener = web.onDidReceiveMessage((m: unknown) => {
    if (validate(m) && m.type === 'place' && m.tab === tab && m.where === 'side') move()
  })
  web.html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${web.cspSource}; font-src ${web.cspSource}; script-src 'nonce-${nonce}'">
<link rel="stylesheet" href="${css}"></head>
<body><main class="empty"><p>${away}</p><button class="primary">${moveHere}</button></main>
<script nonce="${nonce}">
const api = acquireVsCodeApi()
document.querySelector('button').addEventListener('click', () => api.postMessage({ type: 'place', tab: '${tab}', where: 'side' }))
</script></body></html>`
  return listener
}
