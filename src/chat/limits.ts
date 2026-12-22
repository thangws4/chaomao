import type { UsageSnapshot, UsageWindow } from '../core/types'

// Windows of a single model do not say whether the account itself has room.
const general = ({ key }: UsageWindow) => /^(?:five_hour|seven_day|codex:(?:primary|secondary))$/.test(key)
const fresh = 30 * 60_000

/** Knows which accounts have hit a limit, and until when. All sessions of an account share it. */
export class Limits {
  private readonly marks = new Map<string, { at: number; until?: number }>()
  constructor(private readonly usage: (id: string) => UsageSnapshot | undefined) {}

  /** A CLI refused a turn because of the limit. Only this proves that the account is out. */
  mark(id: string, now = Date.now()) { this.marks.set(id, { at: now }) }
  /** A turn that began at `since` has succeeded, so the account works again. An older turn proves nothing, and neither does one with a full window. */
  clear(id: string, since: number, now = Date.now()) {
    const mark = this.marks.get(id)
    if (mark && mark.at <= since && this.room(id, now).left !== 0) this.marks.delete(id)
  }

  private windows(id: string, now: number) {
    return this.usage(id)?.windows.filter(w => general(w) && !w.disabled && w.usedPercent !== undefined && (w.resetsAt ?? Infinity) > now) ?? []
  }

  /** The account is usable again once all of its full windows have reset. */
  private reset(id: string, now: number) {
    return Math.max(0, ...this.windows(id, now).map(w => w.usedPercent! >= 100 ? w.resetsAt ?? 0 : 0)) || undefined
  }

  limited(id: string, now = Date.now()): { until?: number } | undefined {
    const mark = this.marks.get(id)
    if (!mark) return
    mark.until = this.reset(id, now) ?? mark.until
    if (now < (mark.until ?? mark.at + fresh)) return { until: mark.until }
    this.marks.delete(id)
  }

  room(id: string, now = Date.now()): { left?: number; freeAt?: number } {
    const windows = this.windows(id, now)
    if (!windows.length) return {}
    const left = Math.max(0, Math.round(100 - Math.max(...windows.map(w => w.usedPercent!))))
    const freeAt = left ? undefined : this.reset(id, now)
    return { left, ...(freeAt && { freeAt }) }
  }

  /** The fullest window, if it is nearly used up and was read recently. */
  near(id: string, now = Date.now()) {
    const snapshot = this.usage(id)
    if (snapshot?.status !== 'ok' || now - snapshot.fetchedAt > fresh) return
    const window = this.windows(id, now).sort((a, b) => b.usedPercent! - a.usedPercent!)[0]
    if (!window || window.usedPercent! < 85) return
    return { minutes: window.windowMinutes, used: Math.floor(window.usedPercent!), resetsAt: window.resetsAt }
  }
}
