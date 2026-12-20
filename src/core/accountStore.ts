import { randomUUID } from 'node:crypto'
import { basename, dirname, isAbsolute } from 'node:path'
import { accountPath } from './paths'
import type { Account, ProviderId } from './types'

export interface State {
  get<T>(key: string): T | undefined
  update(key: string, value: unknown): PromiseLike<void>
}

const key = 'agentAccounts.v1'
interface Saved { version: number; accounts: Account[] }

function normalize(accounts: Account[], root: string): Account[] {
  const ids = new Set<string>()
  const defaults = new Set<ProviderId>()
  return accounts.map(({ id, provider, label, isSystemDefault, homeDir, identity, createdAt }, order) => {
    const path = accountPath(root, provider, id)
    if (ids.has(id) || (isSystemDefault && defaults.has(provider)) || !label.trim() ||
        typeof isSystemDefault !== 'boolean' || !Number.isFinite(createdAt)) {
      throw new Error('Dữ liệu tài khoản không hợp lệ')
    }
    if (!isSystemDefault && homeDir !== undefined &&
        (!isAbsolute(homeDir) || basename(homeDir) !== id || basename(dirname(homeDir)) !== provider)) {
      throw new Error('Sai đường dẫn home tài khoản')
    }
    ids.add(id)
    if (isSystemDefault) defaults.add(provider)
    return {
      id, provider, label: label.trim(), isSystemDefault, createdAt, order,
      homeDir: isSystemDefault ? undefined : homeDir ?? path,
      identity: identity && { email: identity.email, plan: identity.plan }
    }
  })
}

export class AccountStore {
  private pending = Promise.resolve()
  private constructor(private readonly state: State, private readonly root: string,
    private accounts: Account[]) {}

  static async open(state: State, root: string) {
    // v0: mảng trần hoặc envelope version 0, thứ tự mặc định theo vị trí.
    const raw = state.get<Saved | Account[]>(key)
    const data = Array.isArray(raw) ? { version: 0, accounts: raw } : raw
    if (data && data.version !== 0 && data.version !== 1) throw new Error('Phiên bản chưa hỗ trợ')
    const sorted = [...(data?.accounts ?? [])].sort((a, b) => a.order - b.order)
    const store = new AccountStore(state, root, normalize(sorted, root))
    if (data?.version === 0) await store.save(store.accounts)
    return store
  }

  list() { return structuredClone(this.accounts) }
  get(id: string) { return structuredClone(this.accounts.find(a => a.id === id)) }

  private async save(accounts: Account[]) {
    await this.state.update(key, { version: 1, accounts })
    this.accounts = accounts
  }

  private change(edit: (items: Account[]) => Account[]) {
    const write = this.pending.then(() => this.save(normalize(edit(this.list()), this.root)))
    this.pending = write.catch(() => {})
    return write
  }

  async add(provider: ProviderId, label: string, isSystemDefault = false) {
    const id = randomUUID()
    await this.change(items => [...items, {
      id, provider, label, isSystemDefault, createdAt: Date.now(), order: items.length
    }])
    return this.get(id)!
  }

  update(id: string, patch: Partial<Pick<Account, 'label' | 'identity'>>) {
    return this.change(items => {
      const item = items.find(a => a.id === id)
      if (!item) throw new Error('Không tìm thấy tài khoản')
      if (patch.label !== undefined) item.label = patch.label
      if ('identity' in patch) item.identity = patch.identity
      return items
    })
  }

  remove(id: string) { return this.change(items => items.filter(a => a.id !== id)) }

  reorder(ids: string[]) {
    return this.change(items => {
      const byId = new Map(items.map(a => [a.id, a]))
      if (ids.length !== items.length || new Set(ids).size !== items.length ||
          ids.some(id => !byId.has(id))) throw new Error('Thứ tự không hợp lệ')
      return ids.map(id => byId.get(id)!)
    })
  }
}
