import { l10n } from 'vscode'
import { record } from '../common'

export function noticeAccess(title: string, description?: string | null) {
  const text = title + '\n' + (description ?? '')
  if (/not eligible|ineligible|eligibility check failed|not_eligible/i.test(text)) return 'eligibility'
  if (/authentication required|unauthenticated|not (?:logged|signed)[ -]in|please (?:log|sign)[ -]?in|login required|invalid_grant/i.test(text)) return 'auth'
}

export function errorAccess(error: unknown) {
  if (!record(error)) return
  if (error.code === -32000) return 'auth'
  const detail = record(error.data) ? error.data.message : error.data
  const reason = noticeAccess(typeof error.message === 'string' ? error.message : '',
    typeof detail === 'string' ? detail : undefined)
  if (reason) return reason
  if (error.code === 401) return 'auth'
  if (error.code === -32003 || (record(error.data) && error.data.errorKind === 'quota_exhausted')) return 'quota'
}

export function eligibility() {
  return l10n.t('This account is not eligible for Antigravity. Check your access with Google or open a session with another account.')
}
