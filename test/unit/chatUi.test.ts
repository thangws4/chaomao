import type { ChatItem } from '../../src/chat/model'
import { Clocks, rows, sessionGroups, thoughtSummary } from '../../webview/chat/reader'
import { randomUUID } from 'node:crypto'
import { expect, it } from 'vitest'
import { validate, type Tab } from '../../src/chat/protocol'
import { target } from '../../webview/chat/links'
import { mentionedFiles, mentions, replayed } from '../../src/chat/mentions'
import { Transcript } from '../../src/chat/model'
import { ChatState, fileName, imageBytes, reveal, trigger } from '../../webview/chat/state'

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
  draft.pending = { attachments: 0, length: draft.text.length }
  draft.attachments = [{ type: 'file', path: 'missing.txt' }]
  store.receive({ ...initial, patches: [], active: tabs[1].id })
  store.receive({ type: 'selection', tab: tabs[1].id, text: 'dòng 2' })
  store.receive({ type: 'submitted', tab, accepted: false })
  expect(draft).toMatchObject({ text: 'đọc', pending: undefined, attachments: [{ path: 'missing.txt' }] })
  draft.pending = { attachments: 1, length: draft.text.length }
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
  expect(tail[1].reply?.parts.join('\n\n')).toBe('a\n\nb')
  expect(tail[2].reply).toBeUndefined()
  expect(rows(items, 0, 6, true).some(r => r.reply)).toBe(false)
  const withImage = [...items, { kind: 'image' as const, id: '6' }]
  expect(rows(withImage, 3, 6, false).some(r => r.reply)).toBe(false)
  expect(rows(withImage, 6, 7, false)[0].reply?.parts).toEqual(['a', 'b'])
})

it('tóm một dòng suy nghĩ, bỏ dấu Markdown nhưng giữ tên biến', () => {
  expect(thoughtSummary('\n**Checking `ms_left`**\n\nDetails')).toBe('Checking ms_left')
  expect(thoughtSummary('## Plan')).toBe('Plan')
  expect(thoughtSummary('')).toBe('')
})

it('reports silence only when the agent owes output for 20 seconds', () => {
  const clock = new Clocks()
  const user: ChatItem = { kind: 'user', id: '0', text: 'go', attachments: [] }
  const tool: ChatItem = { kind: 'tool', id: '1', title: 'test', toolKind: 'execute', locations: [], status: 'in_progress' }
  clock.observe([user], [user], true, false, 1000)
  expect(clock.turn(4500)).toBe(3)
  expect(clock.silent([user], 20999)).toBe(false)
  expect(clock.silent([user], 21000)).toBe(true)
  // A patch for another tab is not output of this session.
  clock.observe([user], [], true, false, 15000)
  expect(clock.silent([user], 21000)).toBe(true)
  clock.observe([user, tool], [tool], true, false, 22000)
  expect(clock.silent([user, tool], 90000)).toBe(false)
  const done: ChatItem = { ...tool, status: 'completed' }
  clock.observe([user, done], [done], true, false, 90000)
  expect(clock.silent([user, done], 109999)).toBe(false)
  expect(clock.silent([user, done], 110000)).toBe(true)
  clock.observe([user, done], [], false, false, 111000)
  expect(clock.silent([user, done], 200000)).toBe(false)
  // A turn that the agent starts on its own has its own clock.
  clock.observe([user, done], [], true, false, 200000)
  expect(clock.turn(205000)).toBe(5)
  clock.observe([user, done], [], true, true, 206000)
  expect(clock.turn(209000)).toBe(0)
})

it('says that a turn has stalled after two minutes, but not while a command or a subagent works', () => {
  const clock = new Clocks()
  const user: ChatItem = { kind: 'user', id: '0', text: 'go', attachments: [] }
  const thought: ChatItem = { kind: 'thinking', id: '1', text: 'Hm', streaming: true }
  const tool: ChatItem = { kind: 'tool', id: '2', title: 'test', toolKind: 'execute', locations: [], status: 'in_progress' }
  clock.observe([user, thought], [user, thought], true, false, 1000)
  expect(clock.stalled([user, thought], 120999)).toBe(false)
  expect(clock.stalled([user, thought], 121000)).toBe(true)
  // Codex said that it connects again.
  clock.heard(121000)
  expect(clock.stalled([user, thought], 122000)).toBe(false)
  expect(clock.stalled([user, thought], 241000)).toBe(true)
  clock.observe([user, tool], [tool], true, false, 241000)
  expect(clock.stalled([user, tool], 900000)).toBe(false)
  expect(clock.stalled([user, { ...tool, status: 'completed' }], 900000)).toBe(true)
  clock.observe([user, tool], [], false, false, 900000)
  expect(clock.stalled([user], 9000000)).toBe(false)
})

it('groups sessions by local day, newest first, and filters by title', () => {
  const now = new Date(2026, 11, 22, 0, 30)
  const entry = (title: string, ...at: [number, number, number, number]) => ({ id: title, title, updatedAt: new Date(...at).toISOString() })
  const entries = [{ id: 'none', title: 'Untitled' }, entry('Old', 2025, 11, 22, 9), entry('Week', 2026, 11, 16, 0),
    entry('Eight days', 2026, 11, 15, 23), entry('Late', 2026, 11, 21, 23), entry('Early', 2026, 11, 21, 0), entry('Now', 2026, 11, 22, 0)]
  expect(sessionGroups(entries, '', now).map(g => [g.name, g.items.map(i => i.entry.title)])).toEqual([
    ['today', ['Now']], ['yesterday', ['Late', 'Early']], ['week', ['Week']], ['older', ['Eight days', 'Old']], ['undated', ['Untitled']]])
  expect(sessionGroups(entries, ' EARLY ', now).flatMap(g => g.items.map(i => i.entry.id))).toEqual(['Early'])
  expect(sessionGroups(entries, 'missing', now)).toEqual([])
})

it('xếp nhóm trước ngày, chỉ hiện phiên lưu trữ khi bật hoặc tìm kiếm', () => {
  const now = new Date()
  const entries = [
    { id: '1', title: 'Now', updatedAt: now.toISOString() },
    { id: '2', title: 'First', group: 'today' },
    { id: '3', title: 'Last', group: 'today', updatedAt: now.toISOString() },
    { id: '4', title: 'Hidden', group: 'Old', archived: true }
  ]
  const groups = (query: string, show = false) => sessionGroups(entries, query, now, show)
    .map(g => [g.name, g.items.map(i => i.entry.id)])
  expect(groups('  ')).toEqual([['today', ['3', '2']], ['today', ['1']]])
  expect(groups('', true)).toEqual([['Old', ['4']], ...groups('')])
  expect(groups(' HIDDEN ')).toEqual([['Old', ['4']]])
  expect(groups('old')).toEqual([['Old', ['4']]])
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

it('hội thoại dài vẫn nhận tin mới khi đọc phía trên, và gửi tin thì về cuối', () => {
  const store = state(), session = store.sessions.get(tab)!
  const add = (from: number, n: number) => store.receive({ ...initial, patches: [{ tab, items: Array.from({ length: n }, (_, i) =>
    ({ kind: 'user' as const, id: String(from + i), text: 'x', attachments: [] })) }] })
  add(0, 400)
  // The user scrolled up. This is not a page, so the list still grows.
  session.anchor = 400
  add(400, 5)
  expect(session.paged).toBe(false)
  reveal(session, '403', 'item-403')
  expect(session).toMatchObject({ anchor: 400, paged: false })
  reveal(session, '3', 'item-3')
  expect(session).toMatchObject({ anchor: 303, paged: true })
  session.pending = { length: 0, attachments: 0 }
  store.receive({ type: 'submitted', tab, accepted: false })
  expect(session.anchor).toBe(303)
  session.pending = { length: 0, attachments: 0 }
  store.receive({ type: 'submitted', tab, accepted: true })
  expect(session).toMatchObject({ anchor: undefined, paged: false })
})

it('tìm đúng tên tệp trong câu, không nhận nhầm tên dài hơn hoặc địa chỉ email', () => {
  const found = (text: string, ...names: string[]) => mentions(text, names).map(m => text.slice(m.start, m.end))
  expect(found('xem @docs/hoc-dung-sa-dieu.md', 'docs/hoc-dung-sa-dieu.md')).toEqual(['@docs/hoc-dung-sa-dieu.md'])
  expect(found('(@a.ts), @a.ts. @a.ts:', 'a.ts')).toHaveLength(3)
  expect(found('@a.tsx @a.ts/b @a.ts:2 @a.ts.map x@a.ts @a.tsé', 'a.ts')).toEqual([])
  expect(found('@a b.md và @a', 'a', 'a b.md')).toEqual(['@a b.md', '@a'])
  expect(found('@a.ts:2-4 @a.ts:2', 'a.ts', 'a.ts:2', 'a.ts:2-4')).toEqual(['@a.ts:2-4', '@a.ts:2'])
  expect(found('@[x](1)+$.ts', '[x](1)+$.ts')).toHaveLength(1)
  expect(mentions('@a.ts', [])).toEqual([])
})

it('đính kèm tệp theo tên trong câu: xóa tên thì bỏ tệp, dán lại thì tệp trở lại', () => {
  const store = state()
  const draft = store.sessions.get(tab)!
  const file = { type: 'file', path: 'docs/a.md' } as const
  const outside = { type: 'file', path: 'docs/a.md', key: randomUUID() } as const
  draft.attachments = [outside, file]
  draft.write('xem @docs/a.md ')
  expect(draft.mentions).toHaveLength(1)
  const { attachments } = draft
  draft.write('xem @docs/a.md nhé')
  expect(draft.attachments).toBe(attachments)
  draft.write('xem @docs/a.m')
  expect(draft.attachments).toEqual([outside])
  draft.write('@docs/a.md')
  expect(draft.attachments).toEqual([outside, file])
  draft.write('')
  draft.files = { query: 'src/b.ts', files: [{ type: 'file', path: 'src/b.ts' }] }
  draft.write('@src/b.ts ')
  expect(draft.attachments).toEqual([outside, { type: 'file', path: 'src/b.ts' }])
  draft.attachments = Array.from({ length: 16 }, () => outside)
  draft.write('@docs/a.md')
  expect(draft.attachments).toHaveLength(16)
})

it('ghi tên tệp của dự án vào câu khi thêm từ editor hoặc hộp chọn tệp, và bỏ khi đã gửi', () => {
  const store = state()
  const draft = store.sessions.get(tab)!
  const file = { type: 'file', path: 'a.ts', range: { start: 2, end: 4 } } as const
  const outside = { type: 'file', path: 'b.pdf', key: randomUUID() } as const
  store.receive({ type: 'selection', tab, text: '', files: [file] })
  expect(draft.text).toBe('@a.ts:2-4 ')
  store.receive({ type: 'selection', tab, text: '', files: [file] })
  expect(draft).toMatchObject({ text: '@a.ts:2-4 ', attachments: [file] })
  store.receive({ type: 'draft', tab, text: '', attachments: [outside] })
  expect(draft.text).toBe('@a.ts:2-4 ')
  draft.pending = { length: draft.text.length, attachments: 2 }
  store.receive({ type: 'draft', tab, text: '', attachments: [{ type: 'file', path: 'c.ts' }] })
  store.receive({ type: 'submitted', tab, accepted: true })
  expect(draft).toMatchObject({ text: '@c.ts ', attachments: [{ path: 'c.ts' }] })
})

it('giữ tệp khi sửa lại tin đã gửi, và nhận lại tệp trong lịch sử của CLI', () => {
  expect(mentionedFiles('so @a.ts:2-4 với @b.ts:7', [{ type: 'file', name: 'a.ts:2-4' }, { type: 'file', name: 'b.ts:7' }, { type: 'file', name: 'c.ts' }])).toEqual([
    { type: 'file', path: 'a.ts', range: { start: 2, end: 4 } }, { type: 'file', path: 'b.ts', range: { start: 7, end: 7 } }])
  expect(replayed('xem @docs/a%20b.md @x.ts:2-2')).toEqual({ text: 'xem @docs/a%20b.md @x.ts:2-2', attachments: [] })
  expect(replayed('xem @docs/học.md và @x.ts:2\n[@h%E1%BB%8Dc.md](file:///home/me/p/docs/h%E1%BB%8Dc.md)[@x.ts#L2-L2](file:///home/me/p/x.ts#L2-L2)'))
    .toEqual({ text: 'xem @docs/học.md và @x.ts:2', attachments: [{ type: 'file', name: 'docs/học.md' }, { type: 'file', name: 'x.ts:2' }] })
  const old = 'xem file này [@a.md](file:///p/a.md)'
  expect(replayed(old).text).toBe(old)
  const loaded = new Transcript(() => {})
  for (const text of ['xem @a.ts @b.ts', '[@a.ts](file:///p/a.ts)', '[@b.ts](file:///p/b.ts)']) {
    loaded.update({ sessionUpdate: 'user_message_chunk', content: { type: 'text', text } })
  }
  expect(loaded.items).toMatchObject([{ text: 'xem @a.ts @b.ts', attachments: [{ name: 'a.ts' }, { name: 'b.ts' }] }])
})
