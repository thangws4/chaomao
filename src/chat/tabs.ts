import { createHash } from 'node:crypto'
import type { Memento } from 'vscode'
import type { Account } from '../core/types'

const key = 'agentAccounts.chat.v1'
interface Saved { id: string; owner: string; cwd: string; sessionId: string }

export function owner(account: Account) {
  return createHash('sha256').update(JSON.stringify([account.provider, account.id, account.homeDir])).digest('hex')
}

export class ChatTabs {
  private previous = ''
  constructor(private readonly state: Memento) {}

  save(tabs: Saved[], active: string) {
    const value = { tabs, active }
    const text = JSON.stringify(value)
    if (text === this.previous) return
    this.previous = text
    void Promise.resolve(this.state.update(key, value)).catch(() => { this.previous = '' })
  }

  restore(accounts: Account[], roots: string[]) {
    const saved = this.state.get<{ tabs: Saved[]; active: string } | Saved[]>(key)
    // 0.3.0 stored only the records here. Its active tab belonged to the editor.
    const records = Array.isArray(saved) ? saved : saved?.tabs
    const active = Array.isArray(saved) ? undefined : saved?.active
    const owners = new Map(accounts.map(a => [owner(a), a]))
    const ids = new Set<string>()
    const sessions = new Set<string>()
    const tabs = (Array.isArray(records) ? records : []).flatMap(r => {
      const account = r && owners.get(r.owner)
      if (!account || !roots.includes(r.cwd) || typeof r.id !== 'string' || !/^[a-f0-9-]{36}$/.test(r.id) ||
          typeof r.sessionId !== 'string' || !r.sessionId || r.sessionId.length > 512) return []
      const session = JSON.stringify([r.owner, r.cwd, r.sessionId])
      if (ids.has(r.id) || sessions.has(session)) return []
      ids.add(r.id)
      sessions.add(session)
      return [{ ...r, account }]
    })
    return { tabs, active: tabs.find(t => t.id === active)?.id ?? tabs[0]?.id ?? '' }
  }
}
