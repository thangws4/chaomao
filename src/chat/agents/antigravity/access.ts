import { l10n } from 'vscode'
import { classifyQuota, record } from '../common'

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
  if (error.code === 429) return 'quota'
  return classifyQuota(error)
}

export function eligibility() {
  return l10n.t('Tài khoản chưa đủ điều kiện dùng Antigravity. Hãy kiểm tra quyền truy cập với Google hoặc mở phiên bằng tài khoản khác.')
}
