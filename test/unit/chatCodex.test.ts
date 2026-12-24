import { join, resolve } from 'node:path'
import { writeFile, mkdtemp } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { expect, it, vi } from 'vitest'
import { home } from './helpers'
import type { AgentSink } from '../../src/chat/agents'
import { codex, checkNode, MissingNode } from '../../src/chat/agents/codex'
import { Session } from '../../src/chat/session'
import { Transcript } from '../../src/chat/model'
import { project } from '../../src/chat/patch'

vi.mock('vscode', () => ({ l10n: { t: (s: string) => s } }))

const factory = () => codex('codex', 'codex.mjs', {})

async function withAgent(test: (session: Session, usage: AgentSink['usage']) => Promise<void>, load?: string) {
  const usage = vi.fn()
  const s = new Session(home, vi.fn(), vi.fn(), usage)
  s.start(Promise.resolve({ ...factory(), file: process.execPath, args: [resolve('test/fakes/acpAgent.mjs')], env: {} }), load)
  try {
    await vi.waitFor(() => expect(s.status).toBe('idle'), { timeout: 3000 })
    await test(s, usage)
  } finally { await s.dispose() }
}

it('replay C0 với lệnh, model, context và quota độc lập dù credits đã hết', () => withAgent(async (s, usage) => {
  expect(s.header.mode).toBe('read-only')
  await s.configure({ id: 'model', value: 'large' })
  expect(s.header.model).toBe('large')
  await s.prompt('codex-main')
  expect(s.model.items.at(-1)).toMatchObject({ kind: 'assistant', markdown: 'blue boat' })
  expect(s.model.items.some(i => i.kind === 'error')).toBe(false)
  expect(s.header).toMatchObject({ mode: 'read-only', model: 'gpt-5.6-luna', context: { used: 10346, size: 258400 } })
  expect(s.header.commands.map(c => c.name)).toContain('status')
  expect(s.header.commands.map(c => c.name)).not.toContain('logout')
  expect(usage).toHaveBeenCalledWith({ plan: 'pro' })
  expect(usage).toHaveBeenLastCalledWith({ windows: [
    { key: 'codex:primary', label: '', usedPercent: 0, windowMinutes: 300, resetsAt: Date.parse('2026-12-21T03:49:16Z') },
    { key: 'codex:secondary', label: '', usedPercent: 2, windowMinutes: 10080, resetsAt: Date.parse('2026-12-27T08:51:19Z') }
  ] })
  await s.configure({ mode: 'agent-full-access' })
  await s.configure({ id: 'mode', value: 'workspace-write' })
  expect(s.status).toBe('idle')
  await s.prompt('codex-unsafe')
  expect(s.status).toBe('failed')
  expect(s.model.items.at(-1)).toMatchObject({ kind: 'error', retryable: false })
}))

it('xác nhận sandbox bằng set_mode dù load và update đều đã báo read-only', () => withAgent(async s => {
  // The fake rejects session/prompt unless it received a safe set_mode.
  expect(s.header.modes).toEqual([{ id: 'read-only', name: 'Read only' }])
  await s.prompt('codex-main')
  expect(s.status).toBe('idle')
  expect(s.model.items.at(-1)).toMatchObject({ kind: 'assistant', markdown: 'blue boat' })
}, 'fake-10'))

it('load có lịch sử và giữ chỉ đọc khi hủy ngay trên card Codex', () => withAgent(async s => {
  expect(s.model.items.some(i => i.kind === 'user')).toBe(true)
  expect(s.header.mode).toBe('read-only')
  const turn = s.prompt('codex-once')
  await vi.waitFor(() => expect(s.status).toBe('permission'))
  const id = s.model.items.at(-1)!.id
  await s.cancel()
  await turn
  expect(s.status).toBe('idle')
  expect(s.model.items[Number(id)]).toMatchObject({ resolved: '' })
  expect(s.model.items.at(-1)).toMatchObject({ kind: 'notice' })
}, 'fake-10'))

it.each([
  ['codex-reject', 2, 'cancel'],
  ['codex-once', 0, 'allow_once'],
  ['codex-amend', 1, 'accept_execpolicy_amendment']
] as const)('Codex trả optionId gốc và kiểm xác nhận host cho %s', (prompt, option, expected) => withAgent(async s => {
  const turn = s.prompt(prompt)
  await vi.waitFor(() => expect(s.status).toBe('permission'))
  const item = s.model.items.at(-1)!
  expect(JSON.stringify(project(item, home))).not.toContain('accept_execpolicy_amendment')
  const confirm = vi.fn(async () => true)
  if (option === 1) {
    await s.choose(item.id, option)
    await s.choose(item.id, option, async () => false)
    expect(s.status).toBe('permission')
  }
  await s.choose(item.id, option, confirm)
  await turn
  expect(confirm).toHaveBeenCalledTimes(option === 1 ? 1 : 0)
  expect(s.status).toBe('idle')
  expect(s.model.items[Number(item.id)]).toMatchObject({ resolved: expected })
  expect(s.model.items.find(i => i.kind === 'tool')).toMatchObject({ status: option === 2 ? 'failed' : 'completed' })
  expect(s.model.items.some(i => i.kind === 'notice')).toBe(option === 2)
}))

it('thay plan theo toolCallId và không để thẻ tool rỗng sau update_steps', () => withAgent(async s => {
  await s.prompt('codex-steps')
  expect(s.model.items).toMatchObject([{ kind: 'user' }, { kind: 'plan', entries: [{ content: 'Check', status: 'completed' }] }])
  await s.prompt('codex-limit')
  expect(s.model.items.at(-1)).toMatchObject({ kind: 'error', message: expect.stringContaining('another account') })
  expect(JSON.stringify(s.model.items)).not.toContain('private detail')
  await s.prompt('codex-expired')
  expect(s.model.items.at(-1)).toMatchObject({ kind: 'auth' })
}))

function observer() {
  const sink = { header: vi.fn(), put: vi.fn(), usage: vi.fn(), working: vi.fn(), received: vi.fn(), login: vi.fn(), fail: vi.fn(), log: vi.fn() }
  const spec = factory()
  return { sink, notify: (method: string, params: unknown) => spec.observe!({ type: 'notification', method, params }, sink),
    thread: (codex: unknown) => spec.observe!({ type: 'update', update: { sessionUpdate: 'session_info_update', _meta: { codex } } }, sink) }
}

it('lọc plan lạ và meter hỏng, không lấy credits hay metadata làm hạn mức', () => {
  const { sink, notify } = observer()
  notify('_auth/status_update', { authStatus: { kind: 'account', account: { plan: 'private' } } })
  notify('quota/status_update', { pools: [{ poolId: 'credits', state: 'exhausted', meters: [] }] })
  notify('quota/status_update', { pools: [null, { poolId: 'codex', meters: [
    { meterId: 'primary', usedPercent: NaN }, { meterId: 'secondary', usedPercent: -1 }
  ] }] })
  expect(sink.usage).not.toHaveBeenCalled()
  expect(sink.put).not.toHaveBeenCalled()
  notify('quota/status_update', { pools: [{ poolId: 'codex', state: 'exhausted', meters: [
    { meterId: 'secondary', usedPercent: 103, resetsAt: 1800000000000, window: 'P1M' },
    { meterId: 'primary', usedPercent: 0.5, resetsAt: 1800000000, window: 'PT90M', label: 'private' }
  ] }] })
  expect(sink.usage).toHaveBeenCalledWith({ windows: [
    { key: 'codex:primary', label: '', usedPercent: 0.5, resetsAt: 1800000000000, windowMinutes: 90 },
    { key: 'codex:secondary', label: '', usedPercent: 100, resetsAt: 1800000000000, windowMinutes: undefined }
  ] })
  notify('quota/status_update', { pools: [{ poolId: 'codex', state: 'exhausted' }] })
  expect(sink.put).not.toHaveBeenCalled()
})

it('thông báo thread không làm lộ lỗi hay tự cấp quyền, phân biệt willRetry và lỗi quota', () => {
  const { sink, thread } = observer()
  thread({ threadStatus: { type: 'active', activeFlags: ['waitingOnApproval'] } })
  expect(sink.put).not.toHaveBeenCalled()
  for (const codexErrorInfo of [{ responseStreamDisconnected: { httpStatusCode: null } }, 'other', undefined]) {
    thread({ error: { message: 'private', additionalDetails: 'private', codexErrorInfo, willRetry: true } })
  }
  expect(sink.log.mock.calls).toEqual(['responseStreamDisconnected', 'other', 'unknown reason'].map(kind => ['Codex reconnects · ' + kind]))
  expect(sink.header).toHaveBeenLastCalledWith({ reconnecting: true })
  thread({ error: { message: 'private', codexErrorInfo: 'usageLimitExceeded', willRetry: false } })
  expect(sink.put.mock.calls).toMatchObject([
    [{ kind: 'error', retryable: false, message: expect.stringContaining('another account') }, 'codex-error-0']
  ])
  thread({ archived: true })
  thread({ closed: true })
  expect(sink.put).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'notice' }), 'codex-thread')
  expect(JSON.stringify(sink.put.mock.calls)).not.toContain('private')
})

it('chỉ hết trạng thái kết nối lại khi model trả lời hoặc lượt kết thúc', () => {
  const { sink, notify, thread } = observer()
  const { observe } = factory()
  thread({ error: { message: 'x', willRetry: true } })
  notify('quota/status_update', { pools: [] })
  observe!({ type: 'update', update: { sessionUpdate: 'usage_update', used: 1, size: 2 } }, sink)
  expect(sink.header.mock.calls.filter(([h]) => 'reconnecting' in h)).toEqual([[{ reconnecting: true }]])
  observe!({ type: 'update', update: { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'x' } } }, sink)
  expect(sink.header).toHaveBeenLastCalledWith({ reconnecting: undefined })
  sink.header.mockClear()
  observe!({ type: 'turn', result: { stopReason: 'end_turn' } }, sink)
  expect(sink.header).toHaveBeenCalledWith({ reconnecting: undefined })
})

it('phát lại đúng các chunk Codex từ session/load của C0', () => {
  const transcript = new Transcript(vi.fn())
  const spec = factory()
  const lines = readFileSync('test/fixtures/chat/codex-load.jsonl', 'utf8').trim().split('\n')
  for (const line of lines) {
    const { message } = JSON.parse(line)
    if (message.method !== 'session/update') continue
    const u = message.params.update
    const mapped = spec.mapUpdate!(u)
    if (mapped !== null) transcript.update(mapped ?? u)
  }
  transcript.finish()
  expect(transcript.items.filter(i => i.kind === 'user')).toHaveLength(3)
  expect(transcript.items.filter(i => i.kind === 'assistant')).toMatchObject([{ markdown: 'blue boat', streaming: false }, { streaming: false }])
})

it('phân biệt shim npm Windows cần node với launcher gọi binary trực tiếp', async () => {
  const path = await mkdtemp(join(home, 'shim-'))
  const env = { PATH: path, PATHEXT: '.exe;.cmd' }
  const cmd = join(path, 'codex.cmd')
  await writeFile(cmd, '@echo off\r\n"%~dp0codex-native.exe" %*')
  await checkNode(env, true)
  await writeFile(cmd, '@echo off\r\n  SET "_prog=node"\r\n"%_prog%" "%~dp0codex.js" %*')
  await expect(checkNode(env, true)).rejects.toThrow(MissingNode)
  await writeFile(join(path, 'node.exe'), '')
  await checkNode(env, true)
})

it('update_steps nhận rawInput ở bản tin sau, không lẫn tool trùng ID giữa hai phiên', () => {
  const first = factory()
  const second = factory()
  expect(first.mapUpdate!({ sessionUpdate: 'tool_call', name: 'update_steps', title: 'Plan', toolCallId: '1' })).toBeNull()
  const update = { sessionUpdate: 'tool_call_update' as const, toolCallId: '1',
    rawInput: { steps: [{ step: 'Read', status: 'inProgress' }] } }
  expect(first.mapUpdate!(update)).toMatchObject({ sessionUpdate: 'plan', entries: [{ content: 'Read', status: 'in_progress' }] })
  expect(second.mapUpdate!(update)).toBeUndefined()
})
