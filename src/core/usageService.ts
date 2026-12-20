import type { State } from './accountStore'
import type { Account, UsageSnapshot } from './types'
import { redact } from './log'

const minute = 60_000
const cacheKey = 'agentAccounts.usage.v1'
interface Options {
  state: State
  accounts(): Account[]
  enabled(account: Account): boolean
  intervalMinutes(): number
  fetch(account: Account, signal: AbortSignal): Promise<UsageSnapshot>
  focused: boolean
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
  lastReset: number
}

// Phản hồi CLI có thể chứa thêm trường nhạy cảm ngoài type của adapter.
function snapshotForCache(id: string, value: UsageSnapshot): UsageSnapshot {
  const { status, credits, fetchedAt, message } = value
  return {
    accountId: id, status, fetchedAt,
    message: message && redact(message),
    credits: credits && { balance: credits.balance, unlimited: credits.unlimited },
    windows: value.windows.map(({ key, label, usedPercent, remainingAmount, disabled, resetsAt, windowMinutes }) =>
      ({ key, label, usedPercent, remainingAmount, disabled, resetsAt, windowMinutes }))
  }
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
  private readonly retry = new Map<string, { failures: number, at: number }>()
  private readonly afterClose = new Map<string, number>()
  private readonly listeners = new Set<(value: UsageSnapshot) => void>()
  private readonly jobs = new Map<string, Job>()
  private readonly queue: Job[] = []
  private readonly active = new Map<string, AbortController>()
  private timer?: NodeJS.Timeout
  private writes = Promise.resolve()

  constructor(private readonly options: Options) {
    this.focused = options.focused
    const saved = options.state.get<Cached[]>(cacheKey) ?? []
    for (const item of saved) this.cache.set(item.snapshot.accountId, item)
    this.schedule()
  }

  get(id: string) { return structuredClone(this.cache.get(id)?.snapshot) }

  isStale(id: string) {
    const item = this.cache.get(id)
    return !item || Date.now() - item.snapshot.fetchedAt >= this.interval()
  }

  private interval() { return Math.max(3, this.options.intervalMinutes() || 10) * minute }

  onDidChange(listener: (value: UsageSnapshot) => void) {
    this.listeners.add(listener)
    return { dispose: () => this.listeners.delete(listener) }
  }

  setFocused(value: boolean) {
    const regained = !this.focused && value
    this.focused = value
    this.schedule(regained)
  }

  terminalClosed(id: string) {
    this.afterClose.set(id, Date.now() + 3000)
    this.schedule()
  }

  refresh(id?: string) {
    return Promise.all(this.options.accounts().filter(a => !id || a.id === id)
      .map(a => this.enqueue(a.id, true)))
  }

  // Một timer cho poll, backoff, đóng terminal và các mốc reset.
  schedule(regained = false) {
    clearTimeout(this.timer)
    if (this.disposed) return
    const accounts = this.options.accounts()
    const ids = new Set(accounts.map(a => a.id))
    for (const [id, controller] of this.active) if (!ids.has(id)) controller.abort()
    for (const id of this.cache.keys()) {
      if (ids.has(id)) continue
      this.cache.delete(id)
      this.retry.delete(id)
      this.afterClose.delete(id)
      this.persist()
    }
    if (!this.focused) return
    const now = Date.now()
    const interval = this.interval()
    let next = Infinity
    for (const account of accounts) {
      const id = account.id
      if (!this.options.enabled(account) || this.jobs.has(id)) continue
      const cached = this.cache.get(id)
      const last = cached?.checkedAt
      const resets = resetTimes(cached?.snapshot).filter(t => t > (cached?.lastReset ?? 0))
      const due = this.retry.get(id)?.at ?? Math.min(
        last === undefined ? now : last + interval,
        regained && last !== undefined && now - last > 5 * minute ? now : Infinity,
        this.afterClose.get(id) ?? Infinity, ...resets)
      if (due <= now) void this.enqueue(id, false)
      else next = Math.min(next, due)
    }
    if (Number.isFinite(next)) this.timer = setTimeout(() => this.schedule(), Math.min(next - now, 2 ** 31 - 1))
  }

  private enqueue(id: string, manual: boolean) {
    if (this.disposed) return Promise.resolve()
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
      if (!account || this.disposed || (!job.manual && (!this.focused || !this.options.enabled(account)))) {
        this.jobs.delete(job.id)
        job.finish()
        continue
      }
      const controller = new AbortController()
      this.active.set(job.id, controller)
      void this.run(account, controller).finally(() => {
        this.active.delete(job.id)
        this.jobs.delete(job.id)
        job.finish()
        this.drain()
        this.schedule()
      })
    }
  }

  private async run(account: Account, controller: AbortController) {
    const { id } = account
    const started = Date.now()
    const previous = this.cache.get(id)
    this.afterClose.delete(id)
    const timer = setTimeout(() => controller.abort(), 15_000)
    let snapshot: UsageSnapshot
    try {
      const { signal } = controller
      const aborted = new Promise<never>((_, reject) =>
        signal.addEventListener('abort', () => reject(new Error('Aborted')), { once: true }))
      const value = await Promise.race([this.options.fetch(account, signal), aborted])
      snapshot = snapshotForCache(id, value)
    } catch {
      snapshot = { accountId: id, fetchedAt: Date.now(), windows: [], status: 'error' }
    } finally {
      clearTimeout(timer)
    }
    if (this.disposed || !this.options.accounts().some(a => a.id === id)) return
    if (snapshot.status === 'error') {
      const failures = (this.retry.get(id)?.failures ?? 0) + 1
      this.retry.set(id, { failures, at: Date.now() + Math.min(30, 2 ** (failures - 1)) * minute })
    } else this.retry.delete(id)

    // Chỉ tiêu thụ mốc đã biết trước request. Mốc mới phát hiện quá hạn
    // được kiểm lại một lần, kể cả khi API tiếp tục trả cùng timestamp.
    const lastReset = Math.max(previous?.lastReset ?? 0,
      ...resetTimes(previous?.snapshot).filter(t => t <= started))
    this.cache.set(id, { snapshot, lastReset, checkedAt: Date.now() })
    this.persist()
    for (const listener of this.listeners) listener(structuredClone(snapshot))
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
