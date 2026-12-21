import type { ProviderId, UsageSnapshot, UsageStatus } from '../core/types'
import type { sidebarStrings } from './strings'

export type SortMode = 'manual' | 'quota'
export type SidebarStrings = ReturnType<typeof sidebarStrings>
export interface AccountView {
  id: string
  label: string
  provider: ProviderId
  isSystemDefault: boolean
  email?: string
  plan?: string
  running: boolean
  terminals: number
  loading: boolean
}
export interface ProviderView {
  id: ProviderId
  name: string
  cli: string
  installed?: boolean
  shared: boolean
  warning?: string
}
export interface StateMessage {
  type: 'state'
  defaultOpenMode: 'chat' | 'terminal'
  providers: ProviderView[]
  accounts: AccountView[]
  usage: Record<string, UsageSnapshot>
  sort: SortMode
  intervalMs: number
  now: number
}
export type HostMessage = StateMessage | { type: 'init', strings: SidebarStrings, language: string }
export type Action = 'openTerminal' | 'refresh' | 'remove' | 'login' | 'rename' | 'revealHome' | 'activate'
export type ClientMessage =
  | { type: 'focus'; focused: boolean }
  | { type: 'ready' | 'addAccount' | 'sort' | 'guide' }
  | { type: 'install', provider: ProviderId }
  | { type: 'reorder', ids: string[] }
  | { type: 'refresh', accountId?: string }
  | { type: 'openTerminal', accountId: string, newTab?: boolean }
  | { type: 'openChat' | Exclude<Action, 'openTerminal' | 'refresh'>, accountId: string }

export function validate(message: unknown, state: Pick<StateMessage, 'providers' | 'accounts'>): message is ClientMessage {
  if (!message || typeof message !== 'object' || Array.isArray(message)) return false
  const data = message as Record<string, unknown>
  const only = (...keys: string[]) => Object.keys(data).every(k => k === 'type' || keys.includes(k))
  const { accounts, providers } = state
  switch (data.type) {
    case 'focus': return only('focused') && typeof data.focused === 'boolean'
    case 'ready': case 'addAccount': case 'sort': case 'guide': return only()
    case 'install': return only('provider') && providers.some(p => p.id === data.provider)
    case 'reorder': {
      const ids = data.ids
      return only('ids') && Array.isArray(ids) && ids.length === accounts.length &&
        new Set(ids).size === accounts.length && accounts.every(a => ids.includes(a.id))
    }
    case 'refresh': if (!('accountId' in data)) return only()
  }
  const account = accounts.find(a => a.id === data.accountId)
  if (!account) return false
  if (data.type === 'openTerminal') return only('accountId', 'newTab') &&
    (!('newTab' in data) || typeof data.newTab === 'boolean')
  if (!only('accountId')) return false
  switch (data.type) {
    case 'activate': return providers.some(p => p.id === account.provider && p.shared)
    case 'revealHome': return !account.isSystemDefault
    case 'openChat': case 'refresh': case 'login': case 'rename': case 'remove': return true
    default: return false
  }
}

export function statusOf(a: AccountView, provider: ProviderView, usage?: UsageSnapshot): UsageStatus | undefined {
  if (!a.isSystemDefault && provider.warning) return 'unavailable'
  if (provider.installed === false) return 'cli_missing'
  if (usage && !(provider.installed && usage.status === 'cli_missing')) return usage.status
  return a.loading ? 'loading' : undefined
}
