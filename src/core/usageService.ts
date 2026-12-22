import type { State } from './accountStore'
import type { Account, UsageSnapshot } from './types'
import { redact } from './log'

const minute = 60_000
const cacheKey = 'agentAccounts.usage.v1'
interface Options {
  state: State
  accounts(): Account[]
  removing?(id: string): boolean
  /** Whether to check this account in the background, given its last result. */
  enabled(account: Account, last?: UsageSnapshot): boolean
  intervalMinutes(): number
  fetch(account: Account, signal: AbortSignal, manual: boolean): Promise<UsageSnapshot>
  focused: boolean
  onError?(message: string): void
  onCacheError?(): void
}

interface Job {
  id: string
  manual: boolean
  done: Promise<void>
  finish(): void
}

interface Cached {
  snapshot: UsageSnapshot
  checkedAt: number
  startedAt: number
}

// Phản hồi CLI có thể chứa thêm trường nhạy cảm ngoài type của adapter.
function snapshotForCache(id: string, value: UsageSnapshot): UsageSnapshot {
  const { status, credits, fetchedAt, message } = value
  return {
    accountId: id, status, fetchedAt, plan: typeof value.plan === 'string' ? value.plan : undefined,
    message: message && redact(message).slice(0, 200),
    credits: credits && { balance: credits.balance, unlimited: credits.unlimited },
    windows: value.windows.map(({ key, label, usedPercent, remainingAmount, disabled, resetsAt, windowMinutes }) =>
      ({ key, label, usedPercent, remainingAmount, disabled, resetsAt, windowMinutes }))
  }
}

function restore(item: Cached): Cached | undefined {
  const s = item?.snapshot
  if (!s || typeof s.accountId !== 'string' || !Number.isFinite(item.checkedAt) ||
      !Number.isFinite(s.fetchedAt) || !Array.isArray(s.windows) ||
      !['ok','not_signed_in','token_expired','not_eligible','unavailable','cli_missing','error'].includes(s.status) ||
      (s.message !== undefined && typeof s.message !== 'string') ||
      (s.credits !== undefined && (!s.credits || typeof s.credits !== 'object' ||
        (s.credits.balance !== undefined && typeof s.credits.balance !== 'string') ||
        (s.credits.unlimited !== undefined && typeof s.credits.unlimited !== 'boolean'))) ||
      s.windows.some(w => !w || typeof w.key !== 'string' || typeof w.label !== 'string' ||
        (w.disabled !== undefined && typeof w.disabled !== 'boolean') ||
        [w.usedPercent, w.remainingAmount, w.resetsAt, w.windowMinutes].some(n => n !== undefined && !Number.isFinite(n)))) return
  return { snapshot: snapshotForCache(s.accountId, s), checkedAt: item.checkedAt,
    startedAt: Number.isFinite(item.startedAt) ? item.startedAt : item.checkedAt }
}

function resetTimes(snapshot?: UsageSnapshot) {
  return snapshot?.windows.flatMap(w =>
    !w.disabled && w.resetsAt && Number.isFinite(w.resetsAt) && w.resetsAt > 0 ? [w.resetsAt] : []
  ) ?? []
}

export class UsageService {
  private focused: boolean
  private disposed = false
  private readonly cache = new Map<string, Cached>()
  private readonly restoredWithMessage = new WeakSet<Cached>()
  private readonly retry = new Map<string, { failures: number, at: number }>()
  private readonly afterTurn = new Map<string, number>()
  private readonly afterClose = new Map<string, number>()
  private readonly pendingLogin = new Set<string>()
  private readonly listeners = new Set<(value: UsageSnapshot) => void>()
  private readonly jobs = new Map<string, Job>()
  private readonly queue: Job[] = []
  private readonly active = new Map<string, AbortController>()
  // Timeout nhả slot ngay, nhưng xóa home phải đợi cả các tiến trình đang thoát.
  private readonly pending = new Map<string, Set<Promise<UsageSnapshot>>>()
  private timer?: NodeJS.Timeout
  private writes = Promise.resolve()

  constructor(private readonly options: Options) {
    this.focused = options.focused
    const saved = options.state.get<Cached[]>(cacheKey) ?? []
    let broken = !Array.isArray(saved)
    if (Array.isArray(saved)) for (const item of saved) {
      const valid = restore(item)
      if (valid) {
        this.cache.set(valid.snapshot.accountId, valid)
        if (valid.snapshot.message) this.restoredWithMessage.add(valid)
      } else broken = true
    }
    if (broken) options.onCacheError?.()
    this.schedule()
  }

  get(id: string) {
    const cached = this.cache.get(id)
    if (!cached) return
    const snapshot = structuredClone(cached.snapshot)
    // Use the current UI's status text instead of a diagnostic saved in a previous locale.
    if (this.restoredWithMessage.has(cached)) delete snapshot.message
    return snapshot
  }

  /** Keeps a measurement that did not come from a check. */
  record(id: string, value: UsageSnapshot) {
    if (this.disposed || this.options.removing?.(id) || !this.options.accounts().some(a => a.id === id)) return
    const now = Date.now()
    this.cache.set(id, { snapshot: snapshotForCache(id, value), startedAt: now, checkedAt: now })
    this.persist()
  }

  forget(id: string) {
    if (this.cache.delete(id)) this.persist()
  }

  isLoading(id: string) { return this.active.has(id) }

  isStale(id: string) {
    const item = this.cache.get(id)
    return !item || Date.now() - item.snapshot.fetchedAt >= this.interval()
  }

  interval() { return Math.max(3, this.options.intervalMinutes() || 10) * minute }

  onDidChange(listener: (value: UsageSnapshot) => void) {
    this.listeners.add(listener)
    return { dispose: () => this.listeners.delete(listener) }
  }

  setFocused(value: boolean) {
    const regained = !this.focused && value
    this.focused = value
    this.schedule(regained)
  }

  turnEnded(id: string) {
    if (this.disposed || this.options.removing?.(id)) return
    this.afterTurn.set(id, Date.now() + 30_000)
    this.schedule()
  }

  terminalClosed(id: string) {
    this.afterClose.set(id, Date.now() + 3000)
    this.schedule()
  }

  async cancel(id: string) {
    this.active.get(id)?.abort()
    const index = this.queue.findIndex(job => job.id === id)
    if (index >= 0) {
      this.queue.splice(index, 1)[0].finish()
      this.jobs.delete(id)
    }
    await this.jobs.get(id)?.done
    await Promise.allSettled(this.pending.get(id) ?? [])
  }

  afterLogin(id: string) {
    // Chỉ tiêu thụ khi bắt đầu đọc phiên mới, kể cả khi đang chờ focus hoặc còn lượt đọc cũ.
    this.pendingLogin.add(id)
    this.schedule()
  }

  private enabled(account: Account) { return this.options.enabled(account, this.cache.get(account.id)?.snapshot) }

  private canCheck(account: Account) {
    return this.focused && (this.pendingLogin.has(account.id) || this.enabled(account))
  }

  refresh(id?: string) {
    return Promise.all(this.options.accounts().filter(a => !id || a.id === id)
      .map(a => this.enqueue(a.id, true)))
  }

  // Một timer cho poll, backoff, kết thúc lượt chat, đóng terminal và các mốc reset.
  schedule(regained = false) {
    clearTimeout(this.timer)
    if (this.disposed) return
    const accounts = this.options.accounts()
    const ids = new Set(accounts.map(a => a.id))
    for (const [id, controller] of this.active) if (!ids.has(id)) controller.abort()
    for (const id of this.pendingLogin) if (!ids.has(id)) this.pendingLogin.delete(id)
    for (const id of this.afterTurn.keys()) if (!ids.has(id)) this.afterTurn.delete(id)
    for (const id of this.afterClose.keys()) if (!ids.has(id)) this.afterClose.delete(id)
    for (const id of this.cache.keys()) {
      if (ids.has(id)) continue
      this.cache.delete(id)
      this.retry.delete(id)
      this.persist()
    }
    for (const a of accounts) {
      if (this.afterTurn.has(a.id) && !this.enabled(a)) this.afterTurn.delete(a.id)
    }
    if (!this.focused) return
    const now = Date.now()
    const interval = this.interval()
    let next = Infinity
    for (const account of accounts) {
      const id = account.id
      if (this.options.removing?.(id) || !this.canCheck(account) || this.jobs.has(id)) continue
      const cached = this.cache.get(id)
      const last = cached?.checkedAt
      const resets = resetTimes(cached?.snapshot).filter(t => t > (cached?.startedAt ?? 0))
        .map(t => Math.max(t, (last ?? now) + minute))
      const due = this.retry.get(id)?.at ?? Math.min(
        this.pendingLogin.has(id) || last === undefined ? now : last + interval,
        regained && last !== undefined && now - last > 5 * minute ? now : Infinity,
        this.afterTurn.get(id) ?? Infinity, this.afterClose.get(id) ?? Infinity, ...resets)
      if (due <= now) void this.enqueue(id, false)
      else next = Math.min(next, due)
    }
    if (Number.isFinite(next)) this.timer = setTimeout(() => this.schedule(), Math.min(next - now, 2 ** 31 - 1))
  }

  private enqueue(id: string, manual: boolean) {
    if (this.disposed || this.options.removing?.(id)) return Promise.resolve()
    const existing = this.jobs.get(id)
    if (existing) {
      existing.manual ||= manual
      return existing.done
    }
    let finish!: () => void
    const done = new Promise<void>(resolve => { finish = resolve })
    const job = { id, manual, finish, done }
    this.jobs.set(id, job)
    this.queue.push(job)
    this.drain()
    return done
  }

  private drain() {
    while (this.queue.length && this.active.size < 2) {
      const job = this.queue.shift()!
      const account = this.options.accounts().find(a => a.id === job.id)
      if (!account || this.disposed || this.options.removing?.(job.id) || (!job.manual && !this.canCheck(account))) {
        this.jobs.delete(job.id)
        job.finish()
        continue
      }
      const controller = new AbortController()
      this.pendingLogin.delete(job.id)
      this.active.set(job.id, controller)
      for (const listener of this.listeners) listener({
        accountId: job.id, windows: [], fetchedAt: 0, ...this.get(job.id), status: 'loading'
      })
      void this.run(account, controller, job.manual).finally(() => {
        this.active.delete(job.id)
        this.jobs.delete(job.id)
        const snapshot = this.get(job.id)
        if (snapshot) for (const listener of this.listeners) listener(snapshot)
        job.finish()
        this.drain()
        this.schedule()
      })
    }
  }

  private async run(account: Account, controller: AbortController, manual: boolean) {
    const { id } = account
    const started = Date.now()
    const previous = this.cache.get(id)
    this.afterTurn.delete(id)
    this.afterClose.delete(id)
    const timer = setTimeout(() => controller.abort(), 15_000)
    let snapshot: UsageSnapshot
    try {
      const { signal } = controller
      const aborted = new Promise<never>((_, reject) =>
        signal.addEventListener('abort', () => reject(new Error('Aborted')), { once: true }))
      const pending = this.pending.get(id) ?? new Set<Promise<UsageSnapshot>>()
      const request = this.options.fetch(account, signal, manual)
      this.pending.set(id, pending)
      pending.add(request)
      const settled = () => {
        pending.delete(request)
        if (!pending.size) this.pending.delete(id)
      }
      void request.then(settled, settled)
      const value = await Promise.race([request, aborted])
      snapshot = snapshotForCache(id, value)
    } catch (error) {
      const detail = controller.signal.aborted ? 'Timeout' : error instanceof Error ? error.message : 'Could not refresh usage'
      snapshot = { accountId: id, fetchedAt: Date.now(), windows: [], status: 'error', message: redact(detail).slice(0, 200) }
    } finally {
      clearTimeout(timer)
    }
    if (this.disposed || this.options.removing?.(id) || !this.options.accounts().some(a => a.id === id)) return
    if (snapshot.status === 'error') {
      const message = snapshot.message || 'Could not refresh usage'
      if (previous) snapshot = { ...previous.snapshot, status: 'error', message }
      else snapshot.message = message
      this.options.onError?.(message)
      const failures = (this.retry.get(id)?.failures ?? 0) + 1
      const backoff = Math.min(30, 2 ** (failures - 1)) * minute
      this.retry.set(id, { failures, at: Date.now() + backoff })
    } else this.retry.delete(id)

    this.cache.set(id, { snapshot, startedAt: started, checkedAt: Date.now() })
    this.persist()
  }

  private persist() {
    const items = [...this.cache.values()]
    this.writes = this.writes.then(() => this.options.state.update(cacheKey, items))
      .catch(() => this.options.onCacheError?.())
  }

  dispose() {
    this.disposed = true
    clearTimeout(this.timer)
    this.listeners.clear()
    for (const controller of this.active.values()) controller.abort()
    this.drain()
  }
}
