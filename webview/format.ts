import type { UsageWindow } from '../src/core/types'
import type { SidebarStrings } from '../src/ui/protocol'

export function windowLabel(w: UsageWindow, text: SidebarStrings['duration']) {
  const minutes = w.windowMinutes
  if (!minutes && !/:(primary|secondary)$/.test(w.key)) return w.label
  const duration = minutes === 10080 ? text.week : !minutes ?
    (w.key.endsWith(':primary') ? text.primary : text.secondary) :
    minutes % 60 === 0 ? minutes / 60 + ' ' + text.hours : minutes + ' ' + text.minutes
  return [w.label, duration].filter(Boolean).join(' · ')
}

export function percent(value: number) {
  // Không báo đã cạn khi provider còn một phần nhỏ hạn mức.
  return (value >= 100 ? 100 : Math.min(99, Math.round(Math.max(0, value)))) + '%'
}

export function countdown(ms: number, units: Pick<SidebarStrings, 'hour' | 'minute'>) {
  const minutes = Math.max(0, Math.ceil(ms / 60000))
  const hours = Math.floor(minutes / 60)
  return (hours ? hours + units.hour + ' ' : '') + String(minutes % 60).padStart(hours ? 2 : 1, '0') + units.minute
}

export function localTime(timestamp: number, language: string) {
  const format = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } as const
  try { return new Intl.DateTimeFormat(language, format).format(timestamp) }
  catch { return new Intl.DateTimeFormat(undefined, format).format(timestamp) }
}

export function resetLabel(at: number, now: number, language: string, text: SidebarStrings) {
  return (at <= now ? text.elapsed : text.reset + ' ' + countdown(at - now, text)) + ' · ' + localTime(at, language)
}

export function detail(w: UsageWindow, text: SidebarStrings) {
  const amount = w.usedPercent !== undefined ? percent(w.usedPercent) + ' ' + text.used :
    w.remainingAmount !== undefined ? w.remainingAmount + ' ' + text.remaining : text.noData
  return w.disabled ? text.disabled + ' · ' + amount : amount
}
