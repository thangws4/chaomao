import type { UsageWindow } from '../../src/core/types'
import type { Props } from '../App'
import { detail, resetLabel, windowLabel } from '../format'

export function UsageBar({ limit, strings: t, language, now }: Pick<Props, 'strings' | 'language' | 'now'> & { limit: UsageWindow }) {
  const label = windowLabel(limit, t.duration)
  const amount = detail(limit, t)
  const reset = limit.resetsAt ? resetLabel(limit.resetsAt, now, language, t) : ''
  const value = limit.usedPercent
  const level = value === undefined ? '' : value >= 100 ? 'full' : value >= 80 ? 'warning' : ''
  return <div class={'limit ' + level} aria-disabled={limit.disabled}>
    <div class="summary"><span>{label}</span><strong>{amount}</strong></div>
    {value !== undefined && <progress aria-label={[label, amount, reset].filter(Boolean).join(', ')} value={value} max={100}/>}
    {reset && <small class="reset">{reset}</small>}
  </div>
}
