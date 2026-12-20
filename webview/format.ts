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
