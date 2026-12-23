import type { Memento } from 'vscode'
import { expect, it } from 'vitest'
import { SessionMarks } from '../../src/chat/sessionMarks'
import { account, Memory } from './helpers'

const storage = 'agentAccounts.chat.sessions.v1'

it('lưu dấu theo tài khoản và phiên, không lưu mã gốc và quên tài khoản đã gỡ', () => {
  const state = new Memory() as unknown as Memento
  const a = account('private-account'), b = account('other'), id = 'private-session'
  const marks = new SessionMarks(state)
  marks.set(a, id, { group: 'Work', unread: true })
  marks.set(a, id, { archived: true })
  marks.set(b, id, { group: 'Home' })
  const saved = state.get<object>(storage)!
  expect(Object.keys(saved)).toEqual([expect.stringMatching(/^[a-f0-9]{64}$/), expect.stringMatching(/^[a-f0-9]{64}$/)])
  expect(JSON.stringify(saved)).not.toContain('private-')
  const next = new SessionMarks(state)
  expect(next.groups(a)).toEqual(['Work'])
  expect(next.get(a, id)).toEqual({ group: 'Work', unread: true, archived: true })
  next.set(a, id, { unread: false, group: '' })
  expect(next.get(a, id)).toEqual({ archived: true })
  next.forget(a)
  expect(next.get(a, id)).toEqual({})
  expect(next.get(b, id)).toEqual({ group: 'Home' })
  next.set(b, id)
  expect(state.get(storage)).toEqual({})
})

it('bỏ dấu sai định dạng và chỉ giữ 1000 phiên sửa gần nhất', async () => {
  const state = new Memory() as unknown as Memento
  const a = account(), marks = new SessionMarks(state)
  for (let i = 0; i <= 1000; i++) marks.set(a, String(i), { unread: true })
  expect(marks.get(a, '0')).toEqual({})
  const saved = state.get<Record<string, object>>(storage)!
  expect(Object.keys(saved)).toHaveLength(1000)
  const [one, two] = Object.keys(saved)
  await state.update(storage, { ...saved, [one]: { ...saved[one], group: 'x'.repeat(41) }, [two]: { ...saved[two], unread: 'true' } })
  const next = new SessionMarks(state)
  expect(next.get(a, '1')).toEqual({})
  expect(next.get(a, '2')).toEqual({})
  expect(next.get(a, '3')).toEqual({ unread: true })
})
