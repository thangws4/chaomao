import { randomUUID } from 'node:crypto'
import { basename, dirname, isAbsolute } from 'node:path'
import { ChangeEvent } from './event'
import { accountPath } from './paths'
import type { Account, ProviderId } from './types'

export interface State {
  get<T>(key: string): T | undefined
  update(key: string, value: unknown): PromiseLike<void>
}

const key = 'agentAccounts.v1'
interface Saved { version: number; accounts: Account[] }

function normalize(accounts: Account[], root: string, invalid?: (a: Account) => void): Account[] {
  const ids = new Set<string>()
  const defaults = new Set<ProviderId>()
  const result: Account[] = []
  function accept({ id, provider, label, isSystemDefault, homeDir, identity, createdAt }: Account) {
    if (typeof id !== 'string' || typeof label !== 'string' || /\p{Cc}/u.test(label) ||
        (identity?.plan !== undefined && typeof identity.plan !== 'string') ||
        (identity?.email !== undefined && typeof identity.email !== 'string')) throw new Error('Metadata không hợp lệ')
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
      id, provider, label: label.trim(), isSystemDefault, createdAt, order: result.length,
      homeDir: isSystemDefault ? undefined : homeDir ?? path,
      identity: identity && { email: identity.email, plan: identity.plan }
    }
  }
  for (const item of accounts) {
    try { result.push(accept(item)) }
    catch (error) {
      if (!invalid) throw error
      invalid(item)
    }
  }
  return result
}

export class AccountStore {
  private readonly changed = new ChangeEvent()
  readonly onDidChange = this.changed.subscribe
  private pending = Promise.resolve()
  private constructor(private readonly state: State, private readonly root: string,
    private accounts: Account[], readonly quarantined: number) {}

  static async open(state: State, root: string) {
    // v0: mảng trần hoặc envelope version 0, thứ tự mặc định theo vị trí.
    const raw = state.get<Saved | Account[]>(key)
    const data = Array.isArray(raw) ? { version: 0, accounts: raw } : raw
    if (data !== undefined && (!data || ![0, 1].includes(data.version) || !Array.isArray(data.accounts))) {
      throw new Error('Kho tài khoản hỏng hoặc phiên bản chưa hỗ trợ. Dữ liệu được giữ nguyên.')
    }
    const sorted = (data?.accounts ?? []).map((item, index) =>
      ({ item, order: Number.isFinite(item?.order) ? item.order : index }))
      .sort((a, b) => a.order - b.order).map(row => row.item)
    const rejected: Account[] = []
    const accounts = normalize(sorted, root, item => rejected.push(item))
    const store = new AccountStore(state, root, accounts, rejected.length)
    if (rejected.length) {
      const quarantine = key + '.quarantine'
      const old = state.get<unknown[]>(quarantine)
      // Chỉ giữ metadata phục hồi, không nhân bản identity hoặc trường lạ.
      const metadata = rejected.map(item => {
        if (!item) return null
        const { id, provider, label, homeDir, isSystemDefault, order, createdAt } = item
        return Object.fromEntries(Object.entries({ id, provider, label, homeDir, isSystemDefault, order, createdAt })
          .filter(([, v]) => ['boolean', 'number', 'string'].includes(typeof v)))
      })
      await state.update(quarantine, [...(Array.isArray(old) ? old : []), ...metadata])
    }
    if (data?.version === 0 || rejected.length) await store.save(accounts)
    return store
  }

  list() { return structuredClone(this.accounts) }
  get(id: string) { return structuredClone(this.accounts.find(a => a.id === id)) }

  private async save(accounts: Account[]) {
    const metadata = accounts.map(a => ({
      ...a, identity: a.identity?.plan ? { plan: a.identity.plan } : undefined
    }))
    await this.state.update(key, { version: 1, accounts: metadata })
    this.accounts = accounts
    this.changed.fire()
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
