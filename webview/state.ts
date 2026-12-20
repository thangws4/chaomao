import type { AccountView, HostMessage, SidebarStrings, StateMessage } from '../src/ui/protocol'
import type { ProviderId } from '../src/core/types'

export interface Model {
  strings?: SidebarStrings
  language: string
  state?: StateMessage
  now: number
  offset: number
  collapsed: ProviderId[]
}
type Change = { type: 'toggle', provider: ProviderId } | { type: 'tick', at: number } |
  { type: 'receive', message: HostMessage, at: number }

export function reduce(model: Model, change: Change): Model {
  switch (change.type) {
    case 'tick': return { ...model, now: change.at + model.offset }
    case 'toggle': {
      const { collapsed } = model
      return { ...model, collapsed: collapsed.includes(change.provider) ?
        collapsed.filter(p => p !== change.provider) : [...collapsed, change.provider] }
    }
    case 'receive': {
      const m = change.message
      if (m.type === 'init') return { ...model, strings: m.strings, language: m.language }
      return { ...model, state: m, now: m.now, offset: m.now - change.at }
    }
  }
}

// Đổi chỗ hai tài khoản cùng nhóm, giữ nguyên vị trí của mọi nhóm khác.
export function move(accounts: AccountView[], account: AccountView, delta: number) {
  const group = accounts.filter(a => a.provider === account.provider)
  const i = group.indexOf(account)
  const target = group[i + delta]
  if (i < 0 || !target) return
  return accounts.map(a => a === target ? account.id : a === account ? target.id : a.id)
}
