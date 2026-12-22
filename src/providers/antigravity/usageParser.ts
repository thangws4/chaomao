import type { UsageSnapshot, UsageStatus, UsageWindow } from '../../core/types'
import { isoReset, safeName } from '../common'

function record(value: unknown): Record<string, unknown> | undefined {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>
}

export function parseUsage(accountId: string, value: unknown): UsageSnapshot {
  const root = record(value)
  const command = record(root?.command)
  const groups = record(command?.data)?.groups
  const windows: UsageWindow[] = []
  if (root?.status === 'SUCCESS' && command?.name === 'usage' && Array.isArray(groups)) {
    for (const [i, group] of groups.entries()) {
      if (!Array.isArray(group?.buckets)) continue
      const name = safeName(group.name) ?? 'Antigravity ' + (i + 1)
      for (const [j, item] of group.buckets.entries()) {
        const bucket = record(item)
        if (!bucket) continue
        const fraction = bucket.remaining_fraction
        const amount = bucket.remaining_amount
        const minutes = bucket.window === 'weekly' ? 10080 : bucket.window === '5h' ? 300 : undefined
        const label = minutes ? name : [name, safeName(bucket.name) ?? safeName(bucket.window)].filter(Boolean).join(' · ')
        const id = safeName(bucket.id)
        const usedPercent = typeof fraction === 'number' && fraction >= 0 && fraction <= 1 ?
          (1 - fraction) * 100 : undefined
        const reset = isoReset(bucket.reset_time)
        windows.push({
          key: 'agy:' + i + ':' + (id ?? j), label, windowMinutes: minutes, usedPercent,
          remainingAmount: usedPercent === undefined && typeof amount === 'number' && Number.isSafeInteger(amount) &&
            amount >= 0 ? amount : undefined,
          disabled: bucket.disabled === true, resetsAt: reset && reset >= Date.UTC(2000, 0) ? reset : undefined
        })
      }
    }
  }
  return { accountId, status: windows.length ? 'ok' : 'unavailable', windows, fetchedAt: Date.now() }
}

export function parseResult(accountId: string, result: { code: number | null, stdout: string, stderr: string }): UsageSnapshot {
  const fail = (status: UsageStatus, message?: string): UsageSnapshot =>
    ({ accountId, status, windows: [], fetchedAt: Date.now(), message })
  if (result.code !== 0) {
    const text = result.stderr + '\n' + result.stdout
    if (/eligib|not eligible/i.test(text)) return fail('not_eligible')
    if (/no quota summary/i.test(text)) return fail('unavailable')
    if (/api[ _-]?key/i.test(text)) return fail('unavailable', 'agy does not support viewing usage with an API key.')
    if (/sign(?:ed)?[ -]?in/i.test(text)) return fail('not_signed_in')
    return fail('error', 'Could not read Antigravity usage.')
  }
  try { return parseUsage(accountId, JSON.parse(result.stdout)) }
  catch { return fail('unavailable', 'The agy response was not valid JSON.') }
}
