import { createHash } from 'node:crypto'
import { window, workspace, type Memento, type WebviewPanel } from 'vscode'
import type { Account } from '../core/types'
import { folders } from './workspace'

export const viewType = 'agentAccounts.chat'
const key = 'agentAccounts.chat.v1'
export interface Saved { id: string; owner: string; cwd: string; sessionId: string }

export function owner(account: Account) {
  return createHash('sha256').update(JSON.stringify([account.provider, account.id, account.homeDir])).digest('hex')
}

export class Serializer {
  private previous = ''
  constructor(private readonly state: Memento) {}

  save(records: Saved[]) {
    const text = JSON.stringify(records)
    if (text === this.previous) return
    this.previous = text
    void Promise.resolve(this.state.update(key, records)).catch(() => { this.previous = '' })
  }

  register(accounts: () => Account[], restore: (view: WebviewPanel, tabs: (Saved & { account: Account })[], active: string) => void) {
    return window.registerWebviewPanelSerializer(viewType, {
      deserializeWebviewPanel: async (view, state: unknown) => {
        const records = this.state.get<Saved[]>(key)
        if (!workspace.isTrusted || !Array.isArray(records) || !state || typeof state !== 'object' ||
          !('tabs' in state) || !Array.isArray(state.tabs)) return view.dispose()
        const ids = new Set(state.tabs)
        const tabs = records.flatMap(r => {
          const account = r && accounts().find(a => owner(a) === r.owner)
          if (!account || !ids.delete(r.id) || !folders().includes(r.cwd) ||
            typeof r.id !== 'string' || !/^[a-f0-9-]{36}$/.test(r.id) ||
            typeof r.sessionId !== 'string' || !r.sessionId || r.sessionId.length > 512) return []
          return [{ ...r, account }]
        })
        if (!tabs.length) return view.dispose()
        const active = 'active' in state && tabs.find(t => t.id === state.active)
        restore(view, tabs, active ? active.id : tabs[0].id)
      }
    })
  }
}
