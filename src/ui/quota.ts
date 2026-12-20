import type { UsageSnapshot, UsageWindow } from '../core/types'

export function closest(snapshot?: UsageSnapshot) {
  let best: UsageWindow | undefined
  for (const w of snapshot?.windows ?? []) {
    if (!w.disabled && w.usedPercent !== undefined && w.usedPercent > (best?.usedPercent ?? -1)) best = w
  }
  return best
}

export function byQuota<T extends { id: string }>(accounts: T[], usage: Record<string, UsageSnapshot>) {
  const scores = new Map(accounts.map(a => [a.id, closest(usage[a.id])?.usedPercent ?? -1]))
  return [...accounts].sort((a, b) => scores.get(b.id)! - scores.get(a.id)!)
}
