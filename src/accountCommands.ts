import { l10n, window, type Terminal } from 'vscode'
import type { AccountStore } from './core/accountStore'
import { removeAccountHome } from './core/paths'
import type { TerminalManager } from './core/terminalManager'
import type { Account, ProviderAdapter, ProviderId } from './core/types'
import type { UsageService } from './core/usageService'
import type { Action } from './ui/protocol'

const names = { codex: 'Codex', claude: 'Claude', antigravity: 'Antigravity' }

export function accountCommands(store: AccountStore, root: string, manager: TerminalManager<Terminal>,
  usage: UsageService, providers: ReadonlyMap<ProviderId, ProviderAdapter>, signal: AbortSignal,
  removing: Set<string>, onRemoved: (id: string) => void) {
  const opening = new Set<string>()

  async function open(account: Account, login: boolean) {
    const adapter = providers.get(account.provider)
    if (!adapter || opening.has(account.id) || removing.has(account.id)) return
    opening.add(account.id)
    try {
      if (!await adapter.detectCli(signal)) {
        void window.showErrorMessage(l10n.t('Không tìm thấy CLI {0} trong PATH.', account.provider))
        return
      }
      await manager.open(account, adapter, { login })
    } finally { opening.delete(account.id) }
  }

  async function add() {
    const choices = [...providers.keys()].flatMap(provider => {
      const label = names[provider]
      const options = [{ label, provider, system: false }]
      if (!store.list().some(a => a.provider === provider && a.isSystemDefault)) {
        options.push({ label: label + ' · System default', provider, system: true })
      }
      return options
    })
    const selected = await window.showQuickPick(choices, { title: l10n.t('Chọn nhà cung cấp') })
    if (!selected) return
    const label = await window.showInputBox({
      title: l10n.t('Tên tài khoản'), value: selected.system ? 'System default' : '',
      validateInput: value => !value.trim() || /\p{Cc}/u.test(value) ? l10n.t('Nhập tên hợp lệ') : undefined
    })
    if (!label) return
    const account = await store.add(selected.provider, label, selected.system)
    if (selected.system) await usage.refresh(account.id)
    else await open(account, true)
  }

  async function remove(account: Account) {
    const keep = l10n.t('Chỉ xóa khỏi danh sách')
    const wipe = l10n.t('Xóa cả thư mục home (đăng xuất vĩnh viễn)')
    const action = await window.showWarningMessage(
      l10n.t('Đóng các terminal và xóa tài khoản “{0}”?', account.label),
      { modal: true }, keep, ...(account.isSystemDefault ? [] : [wipe]))
    const id = account.id
    if (!action || !store.get(id) || removing.has(id)) return
    if (opening.has(id)) {
      void window.showWarningMessage(l10n.t('Terminal đang mở. Hãy thử lại khi lệnh đã khởi chạy.'))
      return
    }
    removing.add(id)
    try {
      await manager.close(id)
      onRemoved(id)
      await usage.cancel(id)
      if (action === wipe && !account.isSystemDefault) await removeAccountHome(root, account)
      await store.remove(id)
    } finally {
      removing.delete(id)
      usage.schedule()
    }
  }

  async function run(action: Action | 'addAccount', id?: string) {
    try {
      if (action === 'addAccount') return await add()
      if (action === 'refresh') {
        if (!id || store.get(id)) await usage.refresh(id)
        return
      }
      const choices = store.list().filter(a => action === 'remove' || providers.has(a.provider))
      if (!choices.length && !id) {
        void window.showInformationMessage(l10n.t('Chưa có tài khoản. Dùng nút + để thêm tài khoản.'))
        return
      }
      const selected = id ? store.get(id) : await window.showQuickPick(choices)
      if (!selected || !store.get(selected.id) || removing.has(selected.id)) return
      if (action === 'remove') await remove(selected)
      else await open(selected, action === 'login')
    } catch {
      if (!signal.aborted) void window.showErrorMessage(action === 'remove' ?
        l10n.t('Không thể xóa tài khoản. Kiểm tra terminal, quyền và đường dẫn homeRoot.') :
        l10n.t('Không thể thực hiện lệnh. Kiểm tra CLI, thư mục home và Shell Integration.'))
    }
  }
  return run
}
