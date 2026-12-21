import type { UsageSnapshot, UsageWindow } from '../core/types'
import { mergeWindows, projectUsage } from './patch'
import type { TabUsage } from './protocol'

// A tier can arrive before any usage measurement. Polling (notably agy)
// can report windows without a tier. Only measurements advance fetchedAt.
export class LiveUsage {
  private readonly plans = new Map<string, { name: string; at: number }>()
  private readonly measurements = new Map<string, { windows: UsageWindow[]; fetchedAt: number }>()

  delete(id: string) {
    this.plans.delete(id)
    this.measurements.delete(id)
  }

  plan(id: string) { return this.plans.get(id)?.name }

  report(id: string, value: TabUsage) {
    const { plan, windows } = projectUsage(value)
    if (plan) this.plans.set(id, { name: plan, at: Date.now() })
    const active = mergeWindows(windows)
    if (active.length) {
      this.measurements.set(id, { windows: mergeWindows(this.measurements.get(id)?.windows, active), fetchedAt: Date.now() })
    }
  }

  snapshot(id: string, poll?: UsageSnapshot): UsageSnapshot | undefined {
    const latest = this.measurements.get(id)
    const tier = this.plans.get(id)
    if (tier && poll && poll.fetchedAt >= tier.at && (poll.plan || poll.status === 'not_signed_in')) {
      this.plans.delete(id)
    }
    const plan = this.plan(id) ?? poll?.plan
    if (latest && (!poll || latest.fetchedAt > poll.fetchedAt)) {
      const windows = mergeWindows(latest.windows)
      if (windows.length) return { ...poll, accountId: id, status: 'ok', message: undefined, fetchedAt: latest.fetchedAt,
        plan, windows: mergeWindows(poll?.windows, windows) }
    }
    this.measurements.delete(id)
    if (poll) return { ...poll, plan, windows: mergeWindows(poll.windows) }
  }
}
