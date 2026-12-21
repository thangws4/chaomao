import { l10n } from 'vscode'
import type { UsageWindow } from '../../../core/types'
import { isoReset } from '../../../providers/common'
import type { PlanType } from '../../../providers/codex/protocol/PlanType'
import { record } from '../common'
import type { AgentSink } from '../../agents'

// The legacy account notification also contains private identity fields.
const plans = new Set<string>([
  'free', 'go', 'plus', 'pro', 'prolite', 'promax', 'team', 'self_serve_business_prolite',
  'self_serve_business_usage_based', 'business', 'ent26', 'hc_consumption', 'law', 'finserv',
  'enterprise_cbp_automation', 'enterprise_cbp_usage_based', 'enterprise', 'edu', 'edu_plus',
  'edu_pro', 'sci', 'sci_plus'
] satisfies PlanType[])

function minutes(value: unknown) {
  if (typeof value !== 'string') return
  // codex-acp formatRateLimitWindow emits exactly one unit.
  const match = /^(?:P(\d+)D|PT(\d+)H|PT(\d+)M)$/.exec(value)
  if (!match) return
  const n = Number(match[1] ?? match[2] ?? match[3]) * (match[1] ? 1440 : match[2] ? 60 : 1)
  return Number.isSafeInteger(n) && n > 0 ? n : undefined
}

function reset(value: unknown) {
  if (typeof value !== 'number') return isoReset(value)
  const ms = value < 1e12 ? value * 1000 : value
  return ms > 0 && ms <= 8.64e15 ? ms : undefined
}

export function notification(method: string, params: unknown, sink: AgentSink) {
  if (!record(params)) return
  if (method === '_auth/status_update') {
    const status = params.authStatus
    if (params.state === 'unauthenticated' || (record(status) && status.state === 'unauthenticated')) return sink.login()
    if (!record(status) || status.kind !== 'account' || !record(status.account)) return
    const plan = status.account.plan
    if (typeof plan === 'string' && plans.has(plan)) sink.usage({ plan })
    return
  }
  if (method !== 'quota/status_update' || !Array.isArray(params.pools)) return
  // An exhausted credits pool is normal on accounts with plan usage left.
  const pool = params.pools.find(p => record(p) && p.poolId === 'codex')
  if (!record(pool)) return
  if (Array.isArray(pool.meters)) {
    const windows: UsageWindow[] = []
    for (const key of ['primary', 'secondary']) {
      const meter = pool.meters.find(m => record(m) && m.meterId === key)
      if (!record(meter)) continue
      const used = meter.usedPercent
      if (typeof used !== 'number' || !Number.isFinite(used) || used < 0) continue
      const windowMinutes = minutes(meter.window)
      windows.push({ key: 'codex:' + key, usedPercent: Math.min(100, used),
        label: windowMinutes ? '' : key === 'primary' ? l10n.t('Chính') : l10n.t('Phụ'),
        windowMinutes, resetsAt: reset(meter.resetsAt) })
    }
    if (windows.length) sink.usage({ windows })
  }
  if (pool.state === 'exhausted') sink.put({ kind: 'error', retryable: false, message: quotaMessage() }, 'codex-limit')
}

export const quotaMessage = () => l10n.t('Đã đạt hạn mức. Mở phiên mới bằng tài khoản khác.')

export function quota(error: unknown) {
  if (!record(error)) return false
  const info = error.codexErrorInfo ?? (record(error.data) ? error.data.codexErrorInfo : undefined)
  return error.code === -32003 || error.code === 429 ||
    (typeof info === 'string' && ['usageLimitExceeded', 'apiKeySpendLimitExceeded', 'projectSpendLimitExceeded',
      'organizationSpendLimitExceeded', 'rateLimitExceeded'].includes(info)) ||
    (typeof error.message === 'string' && /quota|rate[ _-]?limit|usage[ _-]?limit|spend[ _-]?limit|\b429\b/i.test(error.message))
}
