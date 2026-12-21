import type { PromptResponse, SessionUpdate } from '@agentclientprotocol/sdk/unstable'
import { l10n } from 'vscode'
import type { UsageWindow } from '../../../core/types'
import { isoReset } from '../../../providers/common'
import type { AgentSink } from '../../agents'
import { record } from '../common'

// Only vendor plan names and window keys may leave the host. In particular,
// auth labels, account fields and pool labels can contain personal data.
function subscription(value: unknown) {
  if (typeof value !== 'string') return
  const plan = value.trim().replace(/\s+/g, ' ')
  if (/^(?:claude )?(?:free|pro|max(?:[ _-]?(?:5|20)x)?|ultra|team|enterprise|education)$/i.test(plan)) return plan
}

function auth(params: Record<string, unknown>, sink: AgentSink) {
  const legacy = params.authStatus
  const active: unknown = params.state === 'authenticated' && Array.isArray(params.accounts) &&
    params.accounts.find(a => record(a) && a.active === true)
  const meta = record(active) && record(active._meta) && active._meta.claudeCode
  const kind = record(legacy) ? legacy.kind : record(meta) ? meta.kind : undefined
  if (params.state === 'unauthenticated' || kind === 'none') return sink.login()
  // A configured apiKeyHelper can override an existing subscription login.
  if (kind === 'api_key' || kind === 'gateway' || kind === 'external') {
    return sink.fail(l10n.t('Chat cần gói Claude. Hãy kiểm tra cấu hình API key hoặc nguồn đăng nhập bên ngoài của CLI.'))
  }
  if (kind !== 'account') return
  const account = record(legacy) ? legacy.account : meta
  const plan = record(account) && subscription(account.plan)
  if (plan) sink.usage({ plan })
}

function reset(value: unknown) {
  if (typeof value !== 'number') return isoReset(value)
  const ms = value < 1e12 ? value * 1000 : value
  if (Number.isSafeInteger(ms) && ms > 0 && ms <= 8.64e15) return ms
}

function tokens(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

export class ClaudeUsage {
  private readonly windows = new Map<string, UsageWindow>()
  private size = 0
  private measured = false
  private rejected = false

  private meter(source: unknown, percent: unknown, time: unknown) {
    const key = source === 'overage' ? 'extra_usage' : source
    if (typeof key !== 'string' || !/^(five_hour|seven_day(?:_opus|_sonnet|_fable|_haiku|_overage_included)?|extra_usage)$/.test(key)) return false
    if (typeof percent !== 'number' || !Number.isFinite(percent) || percent < 0) return false
    const weekly = key.startsWith('seven_day')
    const prior = this.windows.get(key)
    const resetsAt = reset(time) ?? (prior?.resetsAt && prior.resetsAt > Date.now() ? prior.resetsAt : undefined)
    if (resetsAt && resetsAt <= Date.now()) return false
    this.windows.set(key, {
      key, label: weekly ? key.slice('seven_day'.length).replaceAll('_', ' ').trim() : key === 'extra_usage' ? 'extra usage' : '',
      windowMinutes: weekly ? 10080 : key === 'five_hour' ? 300 : undefined,
      usedPercent: Math.min(100, percent), resetsAt
    })
    return true
  }

  private publish(sink: AgentSink) {
    for (const [key, w] of this.windows) {
      if (w.resetsAt && w.resetsAt <= Date.now()) this.windows.delete(key)
    }
    sink.usage({ windows: [...this.windows.values()].sort((a, b) => a.key.localeCompare(b.key)) })
  }

  rateLimit(info: unknown, sink: AgentSink) {
    if (!record(info)) return
    // Claude events carry fractions. quota/status_update and v1 already use percent.
    const add = (key: unknown, window: unknown) => record(window) && typeof window.utilization === 'number' &&
      this.meter(key, window.utilization * 100, window.resetsAt)
    let changed = false
    if (record(info.unifiedWindows)) {
      for (const [key, window] of Object.entries(info.unifiedWindows)) if (add(key, window)) changed = true
    }
    if (add(info.rateLimitType, info) || changed) this.publish(sink)
  }

  notification(method: string, params: unknown, sink: AgentSink) {
    if (!record(params)) return
    if (method === 'quota/status_update' && Array.isArray(params.pools)) {
      let changed = false
      for (const pool of params.pools) {
        if (!record(pool) || !Array.isArray(pool.meters)) continue
        for (const meter of pool.meters) {
          if (!record(meter)) continue
          const key = pool.poolId === 'plan' ? meter.meterId :
            pool.poolId === 'extra_usage' && meter.meterId === 'monthly_cap' ? 'extra_usage' :
              meter.meterId === 'seven_day' ? pool.poolId : undefined
          if (this.meter(key, meter.usedPercent, meter.resetsAt)) changed = true
        }
      }
      if (changed) this.publish(sink)
      return
    }
    if (method === '_auth/status_update' || method === 'auth/status_update') auth(params, sink)
  }

  update(update: Extract<SessionUpdate, { sessionUpdate: 'usage_update' }>, sink: AgentSink) {
    const rate = update._meta?.['_claude/rateLimit']
    if (record(rate)) {
      this.rejected = rate.status === 'rejected' && rate.isUsingOverage !== true
      this.rateLimit(rate, sink)
    }
    if (!tokens(update.used) || !tokens(update.size) || !update.size) return
    this.measured = true
    this.size = update.size
    sink.header({ context: { used: update.used, size: this.size } })
  }

  endTurn(result: PromptResponse | undefined, sink: AgentSink) {
    // A JSON-RPC error is rendered by Session.classify. Only add an item
    // here when a rejection arrived on an otherwise successful response.
    if (this.rejected && result?.stopReason === 'end_turn') {
      sink.put({ kind: 'error', retryable: true, message: l10n.t('Đã đạt hạn mức. Mở phiên mới bằng tài khoản khác.') })
    }
    this.rejected = false
    // A tool loop can bill multiple inputs. Prefer the last context snapshot
    // over the turn total, and never add model_usage (includes child agents).
    if (!this.measured && result?.stopReason === 'end_turn') {
      const quota = result._meta?.quota
      const count = record(quota) && quota.token_count
      const used = record(count) && tokens(count.totalTokens) ? count.totalTokens : result.usage?.totalTokens
      if (tokens(used)) sink.header({ context: { used, size: this.size } })
    }
    this.measured = false
  }
}
