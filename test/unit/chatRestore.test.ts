import { randomUUID } from 'node:crypto'
import type { Memento } from 'vscode'
import { expect, it } from 'vitest'
import { ChatTabs, owner } from '../../src/chat/tabs'
import { account, home, Memory } from './helpers'

it('chỉ khôi phục đúng tài khoản, home và workspace, loại trùng cả tab lẫn phiên', () => {
  const a = account()
  const saved = { id: randomUUID(), owner: owner(a), cwd: home, sessionId: 'fake-1' }
  const elsewhere = { ...saved, id: randomUUID(), cwd: home + '-outside' }
  const wrong = { ...saved, id: randomUUID(), owner: owner({ ...a, provider: 'codex' }) }
  const tabs = new ChatTabs(new Memory() as unknown as Memento)
  tabs.save([elsewhere, wrong, saved, { ...saved, sessionId: 'fake-2' }, { ...saved, id: randomUUID() }], wrong.id)
  expect(tabs.restore([a], [home])).toEqual({ tabs: [{ ...saved, account: a }], active: saved.id })
  expect(tabs.restore([{ ...a, homeDir: home }], [home]).tabs).toEqual([])
})

it('đọc được bản ghi 0.3.0, bỏ dữ liệu lỗi và chọn tab hợp lệ đầu tiên', async () => {
  const a = account()
  const saved = { id: randomUUID(), owner: owner(a), cwd: home, sessionId: 'fake-1' }
  const state = new Memory()
  await state.update('agentAccounts.chat.v1', [null, { ...saved, sessionId: '' }, saved])
  const tabs = new ChatTabs(state as unknown as Memento)
  expect(tabs.restore([a], [home])).toEqual({ tabs: [{ ...saved, account: a }], active: saved.id })
})
