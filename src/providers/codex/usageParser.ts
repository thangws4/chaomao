import type { UsageSnapshot, UsageStatus, UsageWindow } from '../../core/types'
import type { GetAccountRateLimitsResponse } from './protocol/v2/GetAccountRateLimitsResponse'
import type { RateLimitSnapshot } from './protocol/v2/RateLimitSnapshot'

export class CodexError extends Error {
  constructor(readonly status: UsageStatus, message: string) { super(message) }
}

// Không chuyển message từ backend sang lỗi, vì có thể chứa URL hoặc định danh.
export function rpcError(error: { code?: number, message?: unknown }) {
  const message = typeof error?.message === 'string' ? error.message : ''
  if (/expired|revoked|already used|sign in again|log ?in again|no refresh token|token_expired|invalid_grant|invalid (?:access |bearer )?token|\b401\b/i.test(message)) {
    return new CodexError('token_expired', 'Your Codex session expired. Open a terminal to verify it.')
  }
  if (error?.code === -32600 && /authentication required|not signed in|not logged in/i.test(message)) {
    return new CodexError('not_signed_in', 'Not signed in to Codex')
  }
  if (error?.code === -32601 || error?.code === -32602) {
    return new CodexError('unavailable', 'This Codex version does not support reading usage')
  }
  return new CodexError('error', /\b429\b/.test(message) ? 'Codex HTTP 429' : 'Could not read Codex usage')
}

function parseWindows(id: string, bucket: RateLimitSnapshot): UsageWindow[] {
  const windows: UsageWindow[] = []
  for (const key of ['primary', 'secondary'] as const) {
    const w = bucket?.[key]
    if (!w || !Number.isFinite(w.usedPercent) || w.usedPercent < 0) continue
    const minutes = w.windowDurationMins
    const duration = minutes && Number.isFinite(minutes) && minutes > 0 ? minutes : undefined
    const name = bucket.limitName
    const label = id === 'codex' ? '' : typeof name === 'string' && /^[\w .()-]{1,80}$/.test(name) && name.trim() ? name.trim() : id
    const reset = w.resetsAt
    windows.push({
      key: id + ':' + key, label,
      usedPercent: Math.min(100, w.usedPercent), windowMinutes: duration,
      resetsAt: reset && Number.isFinite(reset) && reset > 0 && reset <= 8.64e12 ? reset * 1000 : undefined
    })
  }
  return windows
}

export function parseUsage(accountId: string, data: GetAccountRateLimitsResponse, fallbackPlan?: string): UsageSnapshot {
  const buckets = data?.rateLimitsByLimitId
  const single = data?.rateLimits
  const windows = Object.entries(buckets ?? {}).flatMap(([id, bucket]) =>
    bucket && /^[\w.-]{1,100}$/.test(id) ? parseWindows(id, bucket) : [])
  if (!windows.length && single) {
    const id = single.limitId && /^[\w.-]{1,100}$/.test(single.limitId) ? single.limitId : 'codex'
    windows.push(...parseWindows(id, single))
  }
  const main = buckets?.codex ?? single ?? Object.values(buckets ?? {}).find(Boolean)
  const credits = main?.credits ?? single?.credits
  const plan = main?.planType ?? single?.planType ?? fallbackPlan
  return {
    accountId, fetchedAt: Date.now(), windows, status: windows.length ? 'ok' : 'unavailable',
    plan: typeof plan === 'string' && /^[\w-]+$/.test(plan) ? plan : undefined,
    credits: credits ? {
      balance: typeof credits.balance === 'string' && /^-?\d+(?:\.\d+)?$/.test(credits.balance) ? credits.balance : undefined,
      unlimited: credits.unlimited === true
    } : undefined
  }
}

export function failure(accountId: string, error: unknown): UsageSnapshot {
  const reason = error instanceof CodexError ? error :
    error instanceof Error && error.message === 'ENOENT' ? new CodexError('cli_missing', 'Could not find the Codex CLI') :
    new CodexError('error', error instanceof Error && error.message === 'Timeout' ?
      'Codex did not respond within 15 seconds' : 'Could not connect to Codex')
  return { accountId, fetchedAt: Date.now(), status: reason.status, message: reason.message, windows: [] }
}
