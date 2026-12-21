import { expect, it } from 'vitest'
import type { UsageSnapshot, UsageWindow } from '../../src/core/types'
import { statusOf, validate, type StateMessage } from '../../src/ui/protocol'
import { byQuota } from '../../src/ui/quota'
import { countdown, localTime, percent, relativeAge } from '../../webview/format'
import { move, reduce, type Model } from '../../webview/state'

const accounts = ['a','b','c','d'].map((id,i) => ({
  id, label: id, isSystemDefault: i === 0, provider: i === 1 ? 'codex' as const : 'claude' as const,
  running: false, terminals: 0, loading: false
}))
const snapshot = (id: string, ...limits: Partial<UsageWindow>[]): UsageSnapshot => ({
  accountId: id, windows: limits.map(w => ({ key: '', label: '', ...w })), status: 'ok', fetchedAt: 1
})
const state: StateMessage = {
  type: 'state', defaultOpenMode: 'chat', accounts, sort: 'manual', intervalMs: 600000, now: 1234,
  providers: [{ id: 'claude', name: 'Claude', cli: 'claude', shared: false }],
  usage: {
    a: snapshot('a', { usedPercent: 100, disabled: true }, { remainingAmount: 0 }),
    b: snapshot('b', { usedPercent: 0 }), c: snapshot('c', { usedPercent: 10 }, { usedPercent: 89 }),
    d: snapshot('d', { usedPercent: 89 })
  }
}
it('xếp theo mức cao nhất, loại bucket tắt, phân biệt 0% và thiếu %, ổn định khi hòa', () => {
  expect(byQuota(accounts, state.usage).map(a => a.id)).toEqual(['c','d','b','a'])
  expect(move(accounts, accounts[0], 1)).toEqual(['c','b','a','d'])
  expect(move(accounts, accounts[0], -1)).toBeUndefined()
})
it('tick theo độ lệch đồng hồ host, đổi nhóm được giữ qua snapshot mới, xóa dữ liệu cũ', () => {
  const initial: Model = { language: 'vi', collapsed: [], offset: 0, now: 0 }
  const first = reduce(initial, { type: 'receive', at: 42, message: state })
  const folded = reduce(first, { type: 'toggle', provider: 'claude' })
  expect(reduce(folded, { type: 'tick', at: 30042 }).now).toBe(31234)
  const next = reduce(folded, { type: 'receive', at: 30043, message: { ...state, usage: {}, now: 32100 } })
  expect(next.state?.usage).toEqual({})
  expect(next.collapsed).toEqual(['claude'])
  expect(reduce(next, { type: 'tick', at: 60043 }).now).toBe(62100)
  expect(first.collapsed).toEqual([])
})
it('đếm ngược làm tròn lên, giữ giờ địa phương và không báo cạn sớm', () => {
  const units = { day: 'n', hour: 'g', minute: 'p' }
  expect([1, -1, 3900000, 7980000].map(ms => countdown(ms, units))).toEqual(['1p','0p','1g 05p','2g 13p'])
  expect(countdown(24 * 3600000, units)).toBe('1n 00g')
  expect(countdown(123 * 3600000, units)).toBe('5n 03g')
  expect([0, 33.8, 99.99, 104].map(percent)).toEqual(['0%', '34%', '99%', '100%'])
})
it('qua nửa đêm thêm ngày địa phương ngay cả khi chỉ còn vài phút', () => {
  const now = new Date(2026, 11, 31, 23, 55).getTime()
  const next = new Date(2027, 0, 1, 0, 5).getTime()
  expect(localTime(next, now, 'en-GB')).toMatch(/01\/01.*00:05/)
  expect(localTime(next, next - 60_000, 'en-GB')).toBe('00:05')
  expect(localTime(next, now, 'invalid_locale')).not.toBe('00:05')
})
it('đổi đơn vị tuổi dữ liệu theo số phút, giờ và ngày đã qua', () => {
  expect([59, 60, 1439, 4320].map(m => relativeAge(m * 60_000, 'vi'))).toEqual([
    '59 phút trước', '1 giờ trước', '23 giờ trước', '3 ngày trước'
  ])
})
it('chỉ báo đang tải ở lần đầu và giữ cả trạng thái lỗi trong lúc cập nhật', () => {
  const row = { ...accounts[0], loading: true }
  const provider = state.providers[0]
  expect(statusOf(row, provider)).toBe('loading')
  expect(statusOf(row, provider, state.usage.a)).toBe('ok')
  expect(statusOf(row, provider, { ...state.usage.a, status: 'not_signed_in' })).toBe('not_signed_in')
  const missing = { ...state.usage.a, status: 'cli_missing' as const }
  expect(statusOf(accounts[0], { ...provider, installed: true }, missing)).toBeUndefined()
  expect(statusOf(accounts[0], { ...provider, installed: false }, state.usage.a)).toBe('cli_missing')
})
it('từ chối message giả, home mặc định, shared-switch sai provider, hoán vị thiếu hoặc trùng', () => {
  for (const data of [null, {}, { type: 'constructor' }, { type: 'refresh', accountId: null },
    { type: 'openChat', accountId: 'a', cwd: '/' }, { type: 'openChat', accountId: 'z' },
    { type: 'revealHome', accountId: 'a' }, { type: 'openTerminal', accountId: 'a', newTab: 'yes' },
    { type: 'activate', accountId: 'a' }, { type: 'rename', accountId: 'z' }, { type: 'ready', path: '' },
    { type: 'reorder', ids: ['a','b','c'] }, { type: 'reorder', ids: ['a','b','c','a'] }]) {
    expect(validate(data, state)).toBe(false)
  }
  expect(validate({ type: 'refresh' }, state)).toBe(true)
  expect(validate({ type: 'openTerminal', accountId: 'c', newTab: true }, state)).toBe(true)
  expect(validate({ type: 'reorder', ids: ['b','c','d','a'] }, state)).toBe(true)
})
