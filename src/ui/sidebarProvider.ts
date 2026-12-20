import type { Action, AccountView, StateMessage } from './protocol'
import { randomBytes } from 'node:crypto'
import { Uri, l10n, type WebviewView, type WebviewViewProvider } from 'vscode'

export class SidebarProvider implements WebviewViewProvider {
  private readonly strings = {
    open: l10n.t('Mở terminal'), refresh: l10n.t('Làm mới'), login: l10n.t('Đăng nhập'),
    remove: l10n.t('Xóa tài khoản'), used: l10n.t('đã dùng'), reset: l10n.t('Đặt lại lúc'),
    credits: l10n.t('Tín dụng'), unlimited: l10n.t('Không giới hạn'), updated: l10n.t('Cập nhật'),
    duration: { week: l10n.t('Tuần'), primary: l10n.t('Chính'), secondary: l10n.t('Phụ'),
      hours: l10n.t('giờ'), minutes: l10n.t('phút') },
    remaining: l10n.t('còn lại'), disabled: l10n.t('Đã tắt'),
    pending: l10n.t('Chưa cập nhật'),
    statuses: {
      ok: l10n.t('Đã cập nhật'), loading: l10n.t('Đang tải…'), not_signed_in: l10n.t('Chưa đăng nhập'),
      token_expired: l10n.t('Phiên hết hạn'), not_eligible: l10n.t('Không đủ điều kiện'),
      cli_missing: l10n.t('Không tìm thấy CLI'), unavailable: l10n.t('Không có dữ liệu'), error: l10n.t('Lỗi cập nhật')
    }
  }
  private view?: WebviewView

  constructor(private readonly root: Uri, private readonly warnings: string[], private readonly failure?: string,
    private readonly accounts: () => AccountView[] = () => [],
    private readonly action?: (action: Action, id: string) => void) {}

  update() {
    if (this.view?.visible) void this.view.webview.postMessage({
      type: 'state', accounts: this.accounts(), strings: this.strings
    } satisfies StateMessage)
  }

  resolveWebviewView(view: WebviewView) {
    this.view = view
    const { webview } = view
    const visibility = view.onDidChangeVisibility(() => this.update())
    const listener = webview.onDidReceiveMessage(message => {
      if (message?.type === 'ready') return this.update()
      if (['openTerminal', 'refresh', 'remove', 'login'].includes(message?.type) &&
          this.accounts().some(a => a.id === message.accountId)) this.action?.(message.type, message.accountId)
    })
    view.onDidDispose(() => {
      listener.dispose()
      visibility.dispose()
      if (this.view === view) this.view = undefined
    })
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
