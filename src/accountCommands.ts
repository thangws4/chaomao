import { commands, Uri, l10n, window, type Terminal } from 'vscode'
import type { AccountStore } from './core/accountStore'
import { removeAccountHome } from './core/paths'
import type { LaunchOptions, SessionManager } from './terminalPanel/sessionManager'
import type { TerminalManager } from './core/terminalManager'
import { providerNames, type Account, type ProviderAdapter, type ProviderId } from './core/types'
import type { UsageService } from './core/usageService'
import type { Action } from './ui/protocol'
import type { Log } from './core/log'

interface CommandContext {
  store: AccountStore
  root: string
  manager: TerminalManager<Terminal>
  panel: Pick<SessionManager, 'open' | 'close'>
  usage: UsageService
  providers: ReadonlyMap<ProviderId, ProviderAdapter>
  signal: AbortSignal
  removing: Set<string>
  log: Log
  cancelIdentity(id: string): Promise<void>
  refreshIdentity(id: string): Promise<void>
  onRemoved(id: string): void
  onCliDetected(provider: ProviderId, installed: boolean): void
  showGuide(): Promise<void>
}

export function accountCommands(context: CommandContext) {
  const { store, root, manager, usage, providers, signal, removing, log,
    cancelIdentity, refreshIdentity, onRemoved, showGuide } = context
  const opening = new Set<string>()

  async function blocked(provider: ProviderId) {
    const warning = providers.get(provider)?.isolationWarning?.()
    if (!warning) return false
    const guide = l10n.t('Mở hướng dẫn')
    if (await window.showWarningMessage(l10n.t(warning), guide) === guide) await showGuide()
    return true
  }

  async function open(account: Account, login: boolean, newTab: boolean = false, options?: LaunchOptions) {
    const adapter = providers.get(account.provider)
    if (!adapter || opening.has(account.id) || removing.has(account.id)) return
    opening.add(account.id)
    try {
      if (!account.isSystemDefault && await blocked(account.provider)) return
      const cli = await adapter.detectCli(signal)
      context.onCliDetected(account.provider, !!cli)
      if (!cli) {
        void window.showErrorMessage(l10n.t('Không tìm thấy CLI {0} trong PATH.', account.provider))
        return
      }
      if (!login && !options?.native && await context.panel.open(account, adapter, newTab, cli.version, options)) return
      if (!signal.aborted) await manager.open(account, adapter, { login, newTab, cwd: options?.cwd })
    } finally { opening.delete(account.id) }
  }

  const inputLabel = (value: string) => window.showInputBox({
    title: l10n.t('Tên tài khoản'), value,
    validateInput: label => !label.trim() || /\p{Cc}/u.test(label) ? l10n.t('Nhập tên hợp lệ') : undefined
  })

  async function add() {
    const choices = [...providers.keys()].flatMap(provider => {
      const label = providerNames[provider]
      const options = [{ label, provider, system: false }]
      if (!store.list().some(a => a.provider === provider && a.isSystemDefault)) {
        options.push({ label: label + ' · System default', provider, system: true })
      }
      return options
    })
    const selected = await window.showQuickPick(choices, { title: l10n.t('Chọn nhà cung cấp') })
    if (!selected || (!selected.system && await blocked(selected.provider))) return
    if (!selected.system && selected.provider === 'antigravity') {
      const proceed = l10n.t('Tiếp tục')
      if (await window.showWarningMessage(l10n.t('Chế độ thử nghiệm. agy và công cụ con dùng HOME riêng cho Git, SSH, cấu hình agy và MCP. Git được liên kết mặc định, SSH chỉ khi bật .ssh. Chỉ tiếp tục sau khi kiểm chứng cô lập.'),
        { modal: true }, proceed) !== proceed) return
    }
    const label = await inputLabel(selected.system ? 'System default' : '')
    if (!label || (!selected.system && await blocked(selected.provider))) return
    const account = await store.add(selected.provider, label, selected.system)
    if (selected.system && account.provider === 'claude') await refreshIdentity(account.id)
    else if (selected.system) await usage.refresh(account.id)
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
      await context.panel.close(id)
      await manager.close(id)
      let timer: NodeJS.Timeout | undefined
      try {
        await Promise.race([
          Promise.all([cancelIdentity(id), usage.cancel(id)]),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(Object.assign(new Error('CLI chưa thoát'), { code: 'EBUSY' })), 3000)
          })
        ])
      } finally { clearTimeout(timer) }
      try {
        await providers.get(account.provider)?.beforeRemove?.(account, signal)
      } catch (error) {
        if (signal.aborted) return
        if (account.provider !== 'antigravity') throw error
        if (!(error instanceof Error && error.message === 'ENOENT')) {
          void window.showErrorMessage(l10n.t('Không dừng được máy chủ agy. Kiểm tra thư mục home và chạy lại agy server stop trong môi trường tài khoản.'))
          return
        }
        const proceed = l10n.t('Vẫn xóa')
        if (await window.showWarningMessage(l10n.t('Không tìm thấy agy để dừng máy chủ. Hãy chắc chắn máy chủ đã dừng trước khi xóa.'),
          { modal: true }, proceed) !== proceed) return
      }
      if (action === wipe && !account.isSystemDefault) await removeAccountHome(root, account)
      await store.remove(id)
      onRemoved(id)
    } finally {
      removing.delete(id)
      usage.schedule()
    }
  }

  async function run(action: Action | 'addAccount', id?: string, newTab = false, options?: LaunchOptions) {
    try {
      if (action === 'addAccount') return await add()
      if (action === 'refresh') {
        if (!id || store.get(id)) await usage.refresh(id)
        return
      }
      let choices = store.list().filter(a => action === 'remove' || providers.has(a.provider))
      if (options && !id) {
        const available = new Set<ProviderId>()
        await Promise.all([...new Set(choices.map(a => a.provider))].map(async provider => {
          const cli = await providers.get(provider)?.detectCli(signal).catch(() => null)
          context.onCliDetected(provider, !!cli)
          if (cli) available.add(provider)
        }))
        choices = choices.filter(a => available.has(a.provider) && !removing.has(a.id) && a.id !== options.exclude)
        if (!choices.length) {
          void window.showInformationMessage(options.exclude
            ? l10n.t('Không có tài khoản khác có CLI trong PATH.')
            : l10n.t('Cần tài khoản có CLI trong PATH để mở phiên.'))
          return
        }
      }
      if (!choices.length && !id) {
        void window.showInformationMessage(l10n.t('Chưa có tài khoản. Dùng nút + để thêm tài khoản.'))
        return
      }
      const selected = id ? store.get(id) : await window.showQuickPick(choices.map(a => ({ ...a, description: providerNames[a.provider] })))
      if (!selected || !store.get(selected.id) || removing.has(selected.id)) return
      if (action === 'remove') await remove(selected)
      else if (action === 'rename') {
        const label = await inputLabel(selected.label)
        if (label && store.get(selected.id)) await store.update(selected.id, { label })
      } else if (action === 'revealHome') {
        if (!selected.isSystemDefault && selected.homeDir) {
          await commands.executeCommand('revealFileInOS', Uri.file(selected.homeDir))
        }
      } else if (action === 'activate') {
        const provider = providers.get(selected.provider)
        if (provider?.isolation === 'shared-switch') await provider.activate?.(selected)
      } else await open(selected, action === 'login', newTab, options)
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code
      log.write(action + ' — ' + (code ?? (error instanceof Error ? error.message : 'Lỗi thực hiện lệnh')))
      if (action === 'remove' && (code === 'EBUSY' || code === 'EPERM')) {
        void window.showErrorMessage(l10n.t('Thư mục home đang bị khóa. Hãy đóng CLI và thử xóa lại.'))
        return
      }
      if (!signal.aborted) void window.showErrorMessage(action === 'remove' ?
        l10n.t('Không thể xóa tài khoản. Kiểm tra terminal, quyền và đường dẫn homeRoot.') :
        l10n.t('Không thể thực hiện lệnh. Kiểm tra CLI, thư mục home và Shell Integration.'))
    }
  }
  return run
}
