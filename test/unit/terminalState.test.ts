import { expect, it } from 'vitest'
import { afterClose, header, nextTab, persist, restoreState } from '../../src/terminalPanel/state'
import { valid, type TabView } from '../../src/terminalPanel/protocol'
import { account } from './helpers'

it('đổi vòng hai chiều và giữ hàng xóm khi đóng cả nhóm cùng tài khoản', () => {
  const ids = ['first', 'second', 'third', 'last']
  expect(nextTab(ids, 'last', 1)).toBe('first')
  expect(nextTab(ids, 'first', -1)).toBe('last')
  expect(afterClose(ids, 'first', new Set(['second', 'third']))).toBe('first')
  expect(afterClose(ids, 'second', new Set(['second', 'third']))).toBe('last')
  expect(afterClose(ids, 'last', new Set(['last', 'third']))).toBe('second')
  expect(afterClose(ids, 'third', new Set(ids))).toBeUndefined()
})

it('restoration bỏ tài khoản đã xoá, giữ tab trùng và index, chỉ lưu tham chiếu', () => {
  const tabs = ['A', 'B', 'A'].map((reference, i): TabView => ({
    tab: String(i), provider: 'codex', reference, cwd: 'private', shortCwd: '~', label: 'label', status: 'running', live: true
  }))
  const saved = persist({ active: '2', tabs, collapsed: true, header: { plan: 'team', windows: [] } })
  expect(saved).toEqual({ references: ['A', 'B', 'A'], active: 2 })
  const known = new Map([['A', 'one']])
  expect(restoreState(saved, known)).toEqual({ ids: ['one', 'one'], active: 1 })
  expect(restoreState({ reference: 'A' }, known)).toEqual({ ids: ['one'], active: 0 })
  expect(restoreState({ references: ['unknown', null] }, known).ids).toEqual([])
})

it('header chỉ lấy dữ liệu hiển thị, không rò thông tin tài khoản cũ lúc đăng xuất', () => {
  const a = { ...account(), identity: { plan: 'old' } }
  const windows = [{ key: 'week', label: 'Tuần', usedPercent: 100 }]
  const result = { accountId: a.id, fetchedAt: 0, plan: 'new', windows, message: 'private' }
  expect(header(a, { ...result, status: 'error' })).toEqual({ status: 'error', plan: 'new', windows })
  const out = header(a, { ...result, status: 'not_signed_in', windows: [] }, '<redacted>')
  expect(out.plan).toBeUndefined()
  expect(out.email).toBeUndefined()
  expect(header(a, undefined, undefined, true).status).toBe('loading')
})

it('chặn ACK, resize và input từ xterm đã bị hủy kể cả khi chọn lại cùng tab', () => {
  const channel = { tab: 'one', epoch: 'now' }
  const tabs = new Map([['one', true], ['two', true]])
  for (const m of [{ type: 'ack', units: 6 }, { type: 'resize', cols: 40, rows: 20 }, { type: 'input', data: 'x' }]) {
    expect(valid({ ...m, ...channel, epoch: 'old' }, channel, tabs)).toBe(false)
    expect(valid({ ...m, ...channel, tab: 'two' }, channel, tabs)).toBe(false)
    expect(valid({ ...m, ...channel }, channel, tabs)).toBe(true)
  }
  expect(valid({ type: 'close', tab: 'two' }, channel, tabs)).toBe(true)
  expect(valid({ type: 'restart', tab: 'unknown' }, channel, tabs)).toBe(false)
})

it('lệnh clipboard, thả file, xóa và liên kết chỉ hợp lệ cho đúng lần gắn', () => {
  const channel = { tab: 'same', epoch: 'latest' }
  for (const message of [{ type: 'link', data: 'x:2' }, { type: 'paste' }, { type: 'clear' },
    { type: 'copy', data: 'text' }, { type: 'drop', paths: ['/x'] }]) {
    expect(valid({ ...channel, ...message }, channel)).toBe(true)
    expect(valid({ ...channel, ...message, epoch: 'old' }, channel)).toBe(false)
  }
  for (const paths of [null, [''], [{}], ['/ok', 5], ['x'.repeat(4097)], Array(101).fill('x')]) {
    expect(valid({ ...channel, type: 'drop', paths }, channel)).toBe(false)
  }
})
