import { Transcript } from '../../src/chat/model'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, symlink, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { expect, it, vi } from 'vitest'
import { agents, type LaunchSpec } from '../../src/chat/agents'
import { applyDiff, proposedEdits, saveEdits, type FileEdit } from '../../src/chat/edits'
import { problems } from '../../src/chat/editorActions'
import { project } from '../../src/chat/patch'
import { Session } from '../../src/chat/session'
import { lineRange, prepare } from '../../src/chat/ui/files'
import { resolveLink } from '../../src/core/safePath'
import { home } from './helpers'

const host = vi.hoisted(() => ({ l10n: { t: (s: string, ...values: unknown[]) => s.replace(/\{(\d)\}/g, (_, i) => String(values[i])) },
  languages: { getDiagnostics: vi.fn() } }))
vi.mock('vscode', () => host)

async function folder() {
  const cwd = join(home, randomUUID())
  await mkdir(cwd)
  return cwd
}

it('dựng file đầy đủ từ đoạn thay đổi, và từ chối khi không chắc chắn', () => {
  expect(applyDiff('a\nb\nc\n', { oldText: 'b', newText: 'B' })).toBe('a\nB\nc\n')
  expect(applyDiff('a\n', { oldText: 'a\r\n', newText: 'b\r\n' })).toBe('b\n')
  expect(applyDiff('', { oldText: '', newText: 'new' })).toBe('new')
  // The text is not empty, so an empty old text says nothing about the place.
  expect(applyDiff('a', { oldText: '', newText: 'new' })).toBeUndefined()
  expect(applyDiff('a', { oldText: 'x', newText: 'y' })).toBeUndefined()
  expect(applyDiff('b b', { oldText: 'b', newText: '$&' })).toBeUndefined()
  expect(applyDiff('b b', { oldText: 'b', newText: '$&' }, true)).toBe('$& $&')
})

it('đọc và ghi bản người dùng đã sửa, giữ CRLF và không ghi ra ngoài dự án', async () => {
  const cwd = await folder()
  await writeFile(join(cwd, 'a.txt'), 'one\r\ntwo\r\n')
  const diffs = [{ path: 'a.txt', oldText: 'two', newText: '2' }, { path: join(cwd, 'new/b.txt'), oldText: '', newText: 'b\n' }]
  const edits = await proposedEdits(diffs, false, cwd, [cwd])
  expect(edits).toEqual([{ path: 'a.txt', before: 'one\ntwo\n', after: 'one\n2\n' }, { path: join(cwd, 'new/b.txt'), before: '', after: 'b\n' }])
  await saveEdits(edits!, cwd, [cwd])
  expect(await readFile(join(cwd, 'a.txt'), 'utf8')).toBe('one\r\n2\r\n')
  expect(await readFile(join(cwd, 'new/b.txt'), 'utf8')).toBe('b\n')
  // Another program changed the file since the user saw it, so nothing is written.
  await expect(saveEdits(edits!, cwd, [cwd])).rejects.toThrow('changed')
  // Two changes of one file build on each other.
  expect(await proposedEdits([{ path: 'a.txt', oldText: 'one', newText: '1' }, { path: 'a.txt', oldText: '2', newText: 'II' }], false, cwd, []))
    .toEqual([{ path: 'a.txt', before: 'one\n2\n', after: '1\nII\n' }])
  const other = await folder()
  await writeFile(join(other, 'secret.txt'), 'x')
  if (process.platform !== 'win32') await symlink(other, join(cwd, 'link'))
  for (const path of [join(other, 'secret.txt'), '../new.txt', 'link/new.txt', 'link/secret.txt', 'link']) {
    expect(await proposedEdits([{ path, oldText: '', newText: 'y' }], false, cwd, [cwd])).toBeUndefined()
  }
  // Deleting a file, and files that an editor cannot show exactly.
  expect(await proposedEdits([{ path: 'a.txt', oldText: 'one\n2\n', newText: '' }], false, cwd, [])).toBeUndefined()
  await writeFile(join(cwd, 'bom.txt'), '\uFEFFx')
  expect(await proposedEdits([{ path: 'bom.txt', oldText: 'x', newText: 'y' }], false, cwd, [])).toBeUndefined()
})

async function edit(hooks: Partial<LaunchSpec>, decide: (s: Session, id: string, edits: FileEdit[], cwd: string) => Promise<void>) {
  const cwd = await folder()
  await writeFile(join(cwd, 'review.txt'), 'one\ntwo\n')
  const s = new Session(cwd, vi.fn(), vi.fn())
  s.start(Promise.resolve({ ...agents.antigravity('', '', {}), file: process.execPath, args: [resolve('test/fakes/acpAgent.mjs')], ...hooks }))
  try {
    await vi.waitFor(() => expect(s.status).toBe('idle'), { timeout: 5000 })
    void s.prompt('permission-edit')
    await vi.waitFor(() => expect(s.status).toBe('permission'))
    const { id } = s.model.items.at(-1)!
    const proposal = s.proposal(id)!
    const edits = (await proposedEdits(proposal.diffs, proposal.all, cwd, []))!
    expect(edits).toEqual([{ path: 'review.txt', before: 'one\ntwo\n', after: 'one\n2\nmore\n' }])
    await decide(s, id, edits, cwd)
    expect(s.proposal(id)).toBeUndefined()
    await vi.waitFor(() => expect(s.status).toBe('idle'))
    return { s, cwd, text: s.model.items.flatMap(i => i.kind === 'assistant' ? [i.markdown] : []).join('\n') }
  } finally { await s.dispose() }
}

it('gửi bản đã sửa cho Claude trong câu trả lời, và để CLI tự ghi file', async () => {
  const save = vi.fn()
  const { text, cwd } = await edit({ editInput: agents.claude('', '', {}).editInput }, async (s, id, [file]) => {
    expect(await s.allowEdited(id, [{ ...file, after: 'one\n2\n' }], save)).toBe(true)
  })
  const { _meta, outcome } = JSON.parse(text.slice(text.indexOf('{')))
  expect(outcome.outcome).toBe('selected')
  expect(_meta['chaomao/input']).toEqual({ file_path: 'review.txt', old_string: 'one\ntwo\n', new_string: 'one\n2\n', replace_all: false })
  expect(save).not.toHaveBeenCalled()
  expect(await readFile(join(cwd, 'review.txt'), 'utf8')).toBe('one\ntwo\n')
  const { editInput } = agents.claude('', '', {})
  expect(editInput!({ file_path: 'a', content: 'x' }, { path: 'a', before: '', after: 'y' })).toEqual({ file_path: 'a', content: 'y' })
  expect(editInput!({ notebook_path: 'a', new_source: 'x' }, { path: 'a', before: '', after: 'y' })).toBeUndefined()
})

it('tự lưu bản đã sửa cho agent khác, từ chối bản cũ và báo lại cho agent', async () => {
  const { s, cwd, text } = await edit({}, async (s, id, [file], cwd) => {
    const changed = [{ ...file, after: 'one\nTWO\n' }]
    expect(await s.allowEdited(id, changed, () => saveEdits(changed, cwd, []))).toBe(true)
  })
  expect(await readFile(join(cwd, 'review.txt'), 'utf8')).toBe('one\nTWO\n')
  expect(text).toContain('reject')
  expect(s.model.items).toContainEqual(expect.objectContaining({ kind: 'tool', title: 'Edited by you', status: 'completed', diffs: [expect.objectContaining({ added: 1, removed: 1 })] }))
  expect(s.model.items).toContainEqual(expect.objectContaining({ kind: 'user', text: expect.stringContaining('+TWO') }))
})

it('không trả lời yêu cầu khi không lưu được', async () => {
  await edit({}, async (s, id, edits) => {
    await expect(s.allowEdited(id, edits, () => Promise.reject(new Error('changed')))).rejects.toThrow('changed')
    expect(s.status).toBe('permission')
    expect(s.proposal(id)).toBeDefined()
    await s.choose(id, 0)
  })
})

it('gửi file đang mở như một lời nhắc, bỏ qua khi file không còn', async () => {
  const cwd = await folder()
  await writeFile(join(cwd, 'a b.ts'), 'x')
  const range = lineRange({ start: { line: 1 }, end: { line: 4, character: 0 } })
  expect(range).toEqual({ start: 2, end: 4 })
  expect(lineRange({ start: { line: 1 }, end: { line: 1, character: 0 } })).toEqual({ start: 2, end: 2 })
  const { blocks, labels } = await prepare(cwd, [{ type: 'file', path: 'a b.ts', open: true, range }, { type: 'file', path: 'gone.ts', open: true }], false)
  expect(labels).toEqual([{ type: 'file', name: 'a b.ts:2-4', open: true }])
  expect(blocks).toEqual([{ type: 'text', text: '\n\n(In my editor, may not be related: "a b.ts", lines 2-4 selected)' }])
  const loaded = new Transcript(() => {})
  for (const content of [{ type: 'text' as const, text: 'Why?' }, blocks[0]]) loaded.update({ sessionUpdate: 'user_message_chunk', content })
  expect(loaded.items).toMatchObject([{ kind: 'user', text: 'Why?' }])
})

it('chỉ đưa cho agent các lỗi trong dự án, lỗi nặng trước', () => {
  const at = (line: number) => ({ start: { line } })
  const uri = (path: string) => ({ scheme: 'file', fsPath: path })
  host.languages.getDiagnostics.mockReturnValue([
    [uri(join(home, 'p/src/a.ts')), [{ range: at(4), severity: 1, message: 'unused' }, { range: at(1), severity: 0, message: 'type', source: 'ts', code: { value: 2322 } }]],
    [uri(join(home, 'other.ts')), [{ range: at(0), severity: 0, message: 'private' }]]
  ])
  const all = JSON.parse(problems(join(home, 'p')))
  expect(all).toMatchObject({ total: 2, problems: [{ file: 'src/a.ts', line: 2, severity: 'error', source: 'ts', code: 2322, message: 'type' }, { line: 5, severity: 'warning' }] })
  expect(JSON.parse(problems(join(home, 'p'), 'src')).total).toBe(2)
  expect(JSON.parse(problems(join(home, 'p'), 'src/b.ts')).total).toBe(0)
  expect(JSON.parse(problems(join(home, 'p'), '../other.ts'))).toHaveProperty('error')
})

it.skipIf(process.platform === 'win32')('thư mục mở qua symlink vẫn hiện thay đổi, link và lỗi của file', async () => {
  const real = await folder(), cwd = real + '-link'
  await symlink(real, cwd)
  await writeFile(join(real, 'a.txt'), 'one\n')
  const session = new Session(cwd, vi.fn(), vi.fn())
  // A CLI names the folder without its links.
  const tool = (path: string) => session.model.update({ sessionUpdate: 'tool_call', toolCallId: path, title: 'Edit', kind: 'edit', status: 'completed',
    content: [{ type: 'diff', path, oldText: 'one', newText: '1' }], locations: [{ path, line: 1 }] })
  tool(join(real, 'a.txt'))
  tool(join(real + '-other', 'a.txt'))
  expect(session.model.items.map(item => project(item, cwd))).toMatchObject([
    { diffs: [{ path: 'a.txt' }], locations: [{ path: 'a.txt', line: 1 }] }, { diffs: [], locations: [] }])
  const [diff] = session.model.diffs.values()
  expect(await proposedEdits([diff], false, cwd, [cwd])).toEqual([{ path: join(cwd, 'a.txt'), before: 'one\n', after: '1\n' }])
  expect(await resolveLink(join(real, 'a.txt') + ':1', cwd, [cwd])).toEqual({ path: join(cwd, 'a.txt'), line: 0, column: 0 })
  host.languages.getDiagnostics.mockReturnValue([[{ scheme: 'file', fsPath: join(cwd, 'a.txt') }, [{ message: 'bad', severity: 0, range: { start: { line: 0 } } }]]])
  expect(JSON.parse(problems(cwd, join(real, 'a.txt')))).toMatchObject({ total: 1, problems: [{ file: 'a.txt' }] })
})
