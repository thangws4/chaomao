import { createHash } from 'node:crypto'
import type { Memento } from 'vscode'
import type { Account } from '../core/types'
import { owner } from './tabs'

const storage = 'agentAccounts.chat.sessions.v1'
// shortcut: the oldest marks of a project go beyond this, move them to a file if anyone archives more
const maxSessions = 1000
type Marks = { archived?: boolean; unread?: boolean; group?: string }
type Saved = Marks & { owner: string }

function key(account: Account, id: string) {
  return createHash('sha256').update(JSON.stringify([owner(account), id])).digest('hex')
}

export class SessionMarks {
  private readonly saved = new Map<string, Saved>()

  constructor(private readonly state: Memento) {
    const records = state.get<Record<string, Saved>>(storage)
    if (!records || typeof records !== 'object' || Array.isArray(records)) return
    for (const [id, item] of Object.entries(records).slice(-maxSessions)) {
      if (!/^[a-f0-9]{64}$/.test(id) || typeof item?.owner !== 'string' || !/^[a-f0-9]{64}$/.test(item.owner)) continue
      const { archived, unread, group } = item
      if ((archived !== undefined && archived !== true) || (unread !== undefined && unread !== true) ||
          (group !== undefined && (typeof group !== 'string' || !group.trim() || group.length > 40 || /\p{Cc}/u.test(group)))) continue
      if (archived || unread || group) this.saved.set(id, { owner: item.owner, archived, unread, group })
    }
  }

  get(account: Account, id: string): Marks {
    const { archived, unread, group } = this.saved.get(key(account, id)) ?? {}
    return { archived, unread, group }
  }

  groups(account: Account) {
    const hash = owner(account)
    return [...new Set([...this.saved.values()].flatMap(m => m.owner === hash && m.group ? [m.group] : []))].sort()
  }

  read(account: Account, id: string) {
    if (this.get(account, id).unread) this.set(account, id, { unread: false })
  }

  set(account: Account, id: string, change?: Marks) {
    const hash = key(account, id)
    const { archived, unread, group } = change ? { ...this.saved.get(hash), ...change } : {}
    const had = this.saved.delete(hash)
    if (archived || unread || group) {
      this.saved.set(hash, { owner: owner(account), archived: archived || undefined, unread: unread || undefined, group: group || undefined })
      if (this.saved.size > maxSessions) this.saved.delete(this.saved.keys().next().value!)
    } else if (!had) return
    void this.state.update(storage, Object.fromEntries(this.saved))
  }

  forget(account: Account) {
    const hash = owner(account), size = this.saved.size
    for (const [id, item] of this.saved) if (item.owner === hash) this.saved.delete(id)
    if (size !== this.saved.size) void this.state.update(storage, Object.fromEntries(this.saved))
  }
}
