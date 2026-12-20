import { expect, it, vi } from 'vitest'
import { join } from 'node:path'
import { AccountStore } from '../../src/core/accountStore'
import { Memory, home } from './helpers'

it('tuần tự hóa ghi đồng thời, giữ thứ tự và không lộ reference', async () => {
  const state = new Memory()
  const store = await AccountStore.open(state, home)
  const [a, b] = await Promise.all([store.add('codex', ' A '), store.add('codex', 'B', true)])
  expect(a.homeDir).toBe(join(home, 'codex', a.id))
  expect(b.homeDir).toBeUndefined()
  a.label = 'mutated'
  expect(store.get(a.id)?.label).toBe('A')
  await store.update(a.id, { label: 'renamed', identity: { plan: 'team' } })
  await expect(store.add('codex', 'duplicate', true)).rejects.toThrow()
  await expect(store.reorder([a.id, a.id])).rejects.toThrow()
  await store.reorder([b.id, a.id])
  const reopened = await AccountStore.open(state, home)
  expect(reopened.list().map(a => a.label)).toEqual(['B', 'renamed'])
  await reopened.remove(b.id)
  expect(reopened.get(b.id)).toBeUndefined()
  expect(reopened.get(a.id)).toMatchObject({ order: 0, identity: { plan: 'team' } })
})

it('khôi phục sau lỗi ghi và không cập nhật bộ nhớ trước khi ghi xong', async () => {
  const state = new Memory()
  const store = await AccountStore.open(state, home)
  vi.spyOn(state, 'update').mockRejectedValueOnce(new Error())
  await expect(store.add('codex', 'failed')).rejects.toThrow()
  await store.add('claude', 'ok')
  expect(store.list().map(a => a.label)).toEqual(['ok'])
})

it('nâng v0, lọc field lạ, chuẩn hóa order, từ chối ghi đè version tương lai', async () => {
  const state = new Memory()
  const old = await AccountStore.open(state, home)
  const a = await old.add('claude', 'A')
  const b = await old.add('codex', 'B', true)
  const key = 'agentAccounts.v1'
  await state.update(key, { version: 0, accounts: [
    { ...a, order: 8, homeDir: undefined, extra: 'private' }, { ...b, order: 4, homeDir: home }
  ] })
  const store = await AccountStore.open(state, home)
  expect(store.list().map(a => a.order)).toEqual([0, 1])
  expect(store.list()[0].homeDir).toBeUndefined()
  expect(store.list()[1].homeDir).toBe(a.homeDir)
  expect(state.get(key)).toMatchObject({ version: 1 })
  expect(JSON.stringify(state.get(key))).not.toContain('private')
  await state.update(key, { version: 2, accounts: [] })
  await expect(AccountStore.open(state, home)).rejects.toThrow()
  expect(state.get(key)).toMatchObject({ version: 2 })
})

it('chặn metadata dẫn home tài khoản sang thư mục khác', async () => {
  const state = new Memory()
  const store = await AccountStore.open(state, home)
  const a = await store.add('claude', 'A')
  await state.update('agentAccounts.v1', [{ ...a, homeDir: home }])
  const restored = await AccountStore.open(state, home)
  expect(restored.list()).toEqual([])
  expect(restored.quarantined).toBe(1)
})

it('cách ly riêng mục hỏng, giữ thứ tự v0 và chỉ phát event sau khi lưu', async () => {
  const state = new Memory()
  const initial = await AccountStore.open(state, home)
  const a = await initial.add('codex', 'A')
  const b = await initial.add('claude', 'B')
  await state.update('agentAccounts.v1', [{ ...b, order: 9 }, null, { ...a, order: undefined }, { ...a, label: ' ', extra: 'private' }])
  const store = await AccountStore.open(state, home)
  expect(store.list().map(a => a.label)).toEqual(['A', 'B'])
  expect(store.quarantined).toBe(2)
  expect(JSON.stringify(state.get('agentAccounts.v1.quarantine'))).not.toContain('private')
  const counts: number[] = []
  store.onDidChange(() => counts.push(store.list().length))
  await store.remove(a.id)
  await store.add('codex', 'new')
  expect(counts).toEqual([1, 2])
})
