import type { UsageSnapshot } from '../core/types'

export interface AccountView {
  id: string
  label: string
  provider: string
  email?: string
  plan?: string
  terminals: number
  loading: boolean
  usage?: UsageSnapshot
}

export type Action = 'openTerminal' | 'refresh' | 'remove' | 'login'
export interface SidebarStrings {
  open: string
  refresh: string
  login: string
  remove: string
  duration: Record<'week' | 'primary' | 'secondary' | 'hours' | 'minutes', string>
  remaining: string
  disabled: string
  used: string
  reset: string
  credits: string
  unlimited: string
  updated: string
  pending: string
  statuses: Record<UsageSnapshot['status'], string>
}
export interface StateMessage { type: 'state', accounts: AccountView[], strings: SidebarStrings }
