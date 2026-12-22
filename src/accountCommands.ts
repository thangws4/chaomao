import { commands, Uri, l10n, window, type Terminal } from 'vscode'
import type { AccountStore } from './core/accountStore'
import { removeAccountHome } from './core/paths'
import type { Resume, TerminalManager } from './core/terminalManager'
import { providerNames, type Account, type ProviderAdapter, type ProviderId } from './core/types'
import type { UsageService } from './core/usageService'
import type { Action } from './ui/protocol'
import type { Log } from './core/log'

interface CommandContext {
  store: AccountStore
  root: string
  manager: TerminalManager<Terminal>
  usage: UsageService
  providers: ReadonlyMap<ProviderId, ProviderAdapter>
  signal: AbortSignal
  removing: Set<string>
  log: Log
  closeChat(id: string): Promise<void>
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
    const guide = l10n.t('Open guide')
    if (await window.showWarningMessage(l10n.t(warning), guide) === guide) await showGuide()
    return true
  }

  async function open(account: Account, login: boolean, newTab: boolean = false, resume?: Resume) {
    const adapter = providers.get(account.provider)
    if (!adapter || opening.has(account.id) || removing.has(account.id)) return
    opening.add(account.id)
    try {
      if (!account.isSystemDefault && await blocked(account.provider)) return
      const cli = await adapter.detectCli(signal)
      context.onCliDetected(account.provider, !!cli)
      if (!cli) {
        void window.showErrorMessage(l10n.t('Could not find the {0} CLI on PATH.', account.provider))
        return
      }
      if (!signal.aborted) await manager.open(account, adapter, { login, newTab, resume })
    } finally { opening.delete(account.id) }
  }

  const inputLabel = (value: string) => window.showInputBox({
    title: l10n.t('Account name'), value,
    validateInput: label => !label.trim() || /\p{Cc}/u.test(label) ? l10n.t('Enter a valid name') : undefined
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
    const selected = await window.showQuickPick(choices, { title: l10n.t('Select a provider') })
    if (!selected || (!selected.system && await blocked(selected.provider))) return
    if (!selected.system && selected.provider === 'antigravity') {
      const proceed = l10n.t('Continue')
      if (await window.showWarningMessage(l10n.t('This mode is experimental. agy and its child tools use an isolated HOME for Git, SSH, agy configuration, and MCP. Git is linked by default; SSH is linked only if .ssh is enabled. Continue only after verifying isolation.'),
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
    const keep = l10n.t('Remove from list only')
    const wipe = l10n.t('Also delete home folder (permanently sign out)')
    const action = await window.showWarningMessage(
      l10n.t('Close chats and terminals and remove the account “{0}”?', account.label),
      { modal: true }, keep, ...(account.isSystemDefault ? [] : [wipe]))
    const id = account.id
    if (!action || !store.get(id) || removing.has(id)) return
    if (opening.has(id)) {
      void window.showWarningMessage(l10n.t('The terminal is still opening. Try again once the command has started.'))
      return
    }
    removing.add(id)
    try {
      await context.closeChat(id)
      await manager.close(id)
      let timer: NodeJS.Timeout | undefined
      try {
        await Promise.race([
          Promise.all([cancelIdentity(id), usage.cancel(id)]),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(Object.assign(new Error('CLI has not exited'), { code: 'EBUSY' })), 3000)
          })
        ])
      } finally { clearTimeout(timer) }
      try {
        await providers.get(account.provider)?.beforeRemove?.(account, signal)
      } catch (error) {
        if (signal.aborted) return
        if (account.provider !== 'antigravity') throw error
        if (!(error instanceof Error && error.message === 'ENOENT')) {
          void window.showErrorMessage(l10n.t('Could not stop the agy server. Check the home folder and run agy server stop again in the account environment.'))
          return
        }
        const proceed = l10n.t('Remove anyway')
        if (await window.showWarningMessage(l10n.t('Could not find agy to stop the server. Make sure the server has stopped before removing the account.'),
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

  async function run(action: Action | 'addAccount', id?: string, newTab = false, resume?: Resume) {
    try {
      if (action === 'addAccount') return await add()
      if (action === 'refresh') {
        if (!id || store.get(id)) await usage.refresh(id)
        return
      }
      const choices = store.list().filter(a => action === 'remove' || providers.has(a.provider))
      if (!choices.length && !id) {
        void window.showInformationMessage(l10n.t('No accounts yet. Use the + button to add one.'))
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
      } else await open(selected, action === 'login', newTab, resume)
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code
      log.write(action + ' — ' + (code ?? (error instanceof Error ? error.message : 'Command failed')))
      if (action === 'remove' && (code === 'EBUSY' || code === 'EPERM')) {
        void window.showErrorMessage(l10n.t('The home folder is locked. Close the CLI and try again.'))
        return
      }
      if (!signal.aborted) void window.showErrorMessage(action === 'remove' ?
        l10n.t('Could not remove the account. Check the terminal, permissions, and homeRoot path.') :
        l10n.t('Could not run the command. Check the CLI, home folder, and Shell Integration.'))
    }
  }
  return run
}
