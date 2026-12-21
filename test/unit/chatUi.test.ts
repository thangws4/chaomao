import type { ChatItem } from '../../src/chat/model'
import { Clocks, rows } from '../../webview/chat/reader'
import { randomUUID } from 'node:crypto'
import { expect, it } from 'vitest'
import { validate, type Tab } from '../../src/chat/protocol'
import { target } from '../../webview/chat/links'
import { ChatState, fileName, imageBytes, trigger } from '../../webview/chat/state'

const tab = randomUUID()
const tabs: Tab[] = [tab, randomUUID()].map(id => ({
  id, label: 'test', status: 'idle', readOnly: false, queued: false, canResume: false,
  header: { account: 'test', provider: 'antigravity' }
}))
const initial = { type: 'patch', tabs, active: tab, patches: [] } as const

function state() {
  const state = new ChatState()
  state.receive({ ...initial, patches: [] })
  return state
}

it('giữ nháp và đính kèm khi host từ chối, không xóa nháp tab vừa đổi', () => {
  const store = state()
  const draft = store.sessions.get(tab)!
  draft.text = 'đọc'
  draft.pending = { length: draft.text.length }
  draft.attachments = [{ type: 'file', path: 'missing.txt' }]
  store.receive({ ...initial, patches: [], active: tabs[1].id })
  store.receive({ type: 'selection', tab: tabs[1].id, text: 'dòng 2' })
  store.receive({ type: 'submitted', tab, accepted: false })
  expect(draft).toMatchObject({ text: 'đọc', pending: undefined, attachments: [{ path: 'missing.txt' }] })
  draft.pending = { length: draft.text.length }
  store.receive({ type: 'selection', tab, text: 'vùng chọn mới' })
  store.receive({ type: 'submitted', tab, accepted: true })
  expect(draft).toMatchObject({ text: 'vùng chọn mới', attachments: [] })
  expect(store.sessions.get(tabs[1].id)?.text).toBe('dòng 2')
  store.receive({ ...initial, patches: [], tabs: [tabs[1]], active: tabs[1].id })
  store.receive({ type: 'selection', tab, text: 'quá muộn' })
  expect(store.sessions.has(tab)).toBe(false)
})

it('không đọc từng token hoặc thông báo của tab khác trong vùng aria-live', () => {
  const store = state()
  const stream = { kind: 'assistant', id: '0', markdown: 'abc', streaming: true } as const
  const done = { ...stream, markdown: 'abcdef', streaming: false }
  store.receive({ ...initial, patches: [{ tab, items: [stream] }, { tab: tabs[1].id, items: [done] }] })
  expect(store.sessions.get(tab)?.announcement).toBeUndefined()
  expect(store.sessions.get(tabs[1].id)?.announcement).toBeUndefined()
  store.receive({ ...initial, patches: [{ tab, items: [done] }] })
  expect(store.sessions.get(tab)?.announcement).toEqual(done)
})

it('không để kết quả @ cũ ghi đè truy vấn mới, không chọn nhầm @ giữa từ hoặc / giữa câu', () => {
  const store = state()
  const draft = store.sessions.get(tab)!
  draft.files = { query: 'src', files: [{ type: 'file', path: 'src/a.ts' }] }
  store.receive({ type: 'files', tab, query: 's', files: [] })
  expect(draft.files.files[0]?.path).toBe('src/a.ts')
  expect(trigger('đọc @src/a ngay', 10)).toEqual({ start: 4, end: 10, kind: '@', query: 'src/a' })
  expect(trigger('a@b', 3)).toBeUndefined()
  expect(trigger('a /b', 4)).toBeUndefined()
  expect(trigger('/he', 3)?.query).toBe('he')
  expect(fileName({ type: 'file', path: 'src/a.ts', range: { start: 2, end: 3 } })).toBe('src/a.ts:2–3')
})

it('chỉ tạo yêu cầu mở URL web hoặc tệp và dòng qua host', () => {
  expect(target('src/a%20b.ts#L12-L20')).toBe('"src/a b.ts":12')
  expect(target('file:///C:/work/x.ts#L4')).toBe('"C:/work/x.ts":4')
  expect(target('sample.txt:3:2')).toBe('"sample.txt":3:2')
  expect(target('https://example.test/doc?q=1')).toBe('https://example.test/doc?q=1')
  for (const href of ['data:text/html,abc', 'javascript:alert(1)', 'command:workbench.action.quit', 'vscode://open',
    'file://host/share/x', '//host/x', 'a%00b', 'a%22b', 'x:0', 'x#L0']) expect(target(href)).toBeUndefined()
})

it('đếm kích thước nhị phân cộng dồn trừ padding và giới hạn payload clipboard', () => {
  const image = { type: 'image', mimeType: 'image/png', data: 'YQ==' } as const
  expect(imageBytes([image, { type: 'file', path: 'x' }, { ...image, data: 'YWI=' }])).toBe(3)
  const copy = { type: 'copy', tab, text: 'abc' }
  expect(validate(copy)).toBe(true)
  for (const invalid of [{ ...copy, text: '' }, { ...copy, text: 'x'.repeat(100001) }, { ...copy, path: 'x' }]) {
    expect(validate(invalid)).toBe(false)
  }
})

it('không gộp qua câu trả lời, sao chép cả lượt qua trang, không lặp chân lượt', () => {
  const user = { kind: 'user', text: 'question', attachments: [], id: '0' } as const
  const assistant = { kind: 'assistant', markdown: 'a', streaming: false } as const
  const tool = { kind: 'tool', toolKind: 'read', status: 'completed', title: 'read' } as const
  const items: ChatItem[] = [{ ...user, attachments: [] }, { ...assistant, id: '1' },
    { ...tool, locations: [], id: '2' }, { kind: 'thinking', id: '3', text: 'private', streaming: false },
    { ...assistant, id: '4', markdown: 'b' }, { ...tool, locations: [], id: '5' }]
  expect(rows(items, 0, 3, false).some(r => r.reply)).toBe(false)
  const tail = rows(items, 3, 6, false)
  expect(tail.map(r => r.steps?.length)).toEqual([2, undefined, 1])
  expect(tail[2].reply?.parts.join('\n\n')).toBe('a\n\nb')
  expect(rows(items, 0, 6, true).at(-1)?.reply).toBeUndefined()
})

it('đo thời gian trực tiếp của các bước song song, bỏ lịch sử và chốt khi dừng', () => {
  const clock = new Clocks()
  const user: ChatItem = { kind: 'user', id: '0', text: 'go', attachments: [] }
  const step: ChatItem = { kind: 'tool', id: '1', title: 'task', toolKind: 'other', locations: [], status: 'pending' }
  const second = { ...step, id: '2' }
  const items = [user, step, second]
  clock.observe(items, items, false, true, 0)
  expect(clock.elapsed(items, 3000)).toBe(0)
  clock.observe(items, [user, step], true, false, 1000)
  clock.observe(items, [second], true, false, 2000)
  clock.observe(items, [{ ...step, status: 'completed' }], true, false, 4100)
  clock.observe(items, [], false, false, 5500)
  expect(clock.elapsed([step, second], 9000)).toBe(4)
  expect(clock.elapsed([step], 9000)).toBe(3)
  expect(clock.elapsed([user], 9000)).toBe(4)
})
