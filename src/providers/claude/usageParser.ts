import type { UsageSnapshot, UsageWindow } from '../../core/types'
import { isoReset, safeName } from '../common'

export function parseUsage(accountId: string, data: unknown): UsageSnapshot {
  const windows: UsageWindow[] = []
  const queue = [{ key: '', value: data }]
  for (const { key, value } of queue) {
    if (!value || typeof value !== 'object') continue
    const item = value as Record<string, unknown>
    // Match the pinned ACP adapter's quota read. Keep the original scale
    // when the precise value is absent, invalid or redacted.
    const precise = item.utilization_precise
    const percent = typeof precise === 'number' && Number.isFinite(precise) && precise >= 0 && precise <= 100
      ? Math.round(precise * 10) / 10 : item.utilization
    if (typeof percent === 'number' && Number.isFinite(percent) && percent >= 0) {
      const weekly = /^seven_day(?:_|$)/.test(key)
      const label = key === 'five_hour' ? '' : weekly ? key.replace(/^seven_day_?/, '') : key || 'Claude'
      windows.push({
        key: key || 'usage', label: label.replaceAll('_', ' '), usedPercent: Math.min(100, percent),
        resetsAt: isoReset(item.resets_at),
        windowMinutes: key === 'five_hour' ? 300 : weekly ? 10080 : undefined
      })
    }
    for (const [index, [field, nested]] of Object.entries(item).entries()) {
      if (!nested || typeof nested !== 'object') continue
      const part = safeName(field)?.replaceAll('.', '_') ?? 'window-' + index
      queue.push({ key: key ? key + '.' + part : part, value: nested })
    }
  }
  return { accountId, fetchedAt: Date.now(), windows, status: windows.length ? 'ok' : 'unavailable',
    message: windows.length ? undefined : 'Không nhận ra cấu trúc hạn mức Claude.' }
}
