import { expect, it } from 'vitest'
import type { UsageSnapshot, UsageWindow } from '../../src/core/types'
import { validate, type StateMessage } from '../../src/ui/protocol'
import { byQuota } from '../../src/ui/quota'
import { countdown, localTime, percent } from '../../webview/format'
import { move, reduce, type Model } from '../../webview/state'

const accounts = ['a','b','c','d'].map((id,i) => ({
  id, label: id, isSystemDefault: i === 0, provider: i === 1 ? 'codex' as const : 'claude' as const,
  terminals: 0, loading: false
}))
const snapshot = (id: string, ...limits: Partial<UsageWindow>[]): UsageSnapshot => ({
  accountId: id, windows: limits.map(w => ({ key: '', label: '', ...w })), status: 'ok', fetchedAt: 1
})
const state: StateMessage = {
  type: 'state', accounts, sort: 'manual', intervalMs: 600000, now: 1234,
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
  const units = { hour: 'g', minute: 'p' }
  expect([1, -1, 3900000, 7980000].map(ms => countdown(ms, units))).toEqual(['1p','0p','1g 05p','2g 13p'])
  expect(localTime(new Date(2026, 5, 3, 14, 30).getTime(), 'en-US')).toBe('14:30')
  expect([0, 33.8, 99.99, 104].map(percent)).toEqual(['0%', '34%', '99%', '100%'])
})
it('từ chối message giả, home mặc định, shared-switch sai provider, hoán vị thiếu hoặc trùng', () => {
  for (const data of [null, {}, { type: 'constructor' }, { type: 'refresh', accountId: null },
    { type: 'revealHome', accountId: 'a' }, { type: 'openTerminal', accountId: 'a', newTab: 'yes' },
    { type: 'activate', accountId: 'a' }, { type: 'rename', accountId: 'z' }, { type: 'ready', path: '' },
    { type: 'reorder', ids: ['a','b','c'] }, { type: 'reorder', ids: ['a','b','c','a'] }]) {
    expect(validate(data, state)).toBe(false)
  }
  expect(validate({ type: 'refresh' }, state)).toBe(true)
  expect(validate({ type: 'openTerminal', accountId: 'c', newTab: true }, state)).toBe(true)
  expect(validate({ type: 'reorder', ids: ['b','c','d','a'] }, state)).toBe(true)
})
