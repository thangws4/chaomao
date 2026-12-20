import { randomUUID } from 'node:crypto'
import { join, resolve } from 'node:path'
import { expect, it, vi } from 'vitest'
import { account, home } from './helpers'
import { accountEnv, childEnv } from '../../src/core/env'
import { launchSpec } from '../../src/chat/agents'
import { ChatHost, outputLimit } from '../../src/chat/host'
import { Transcript } from '../../src/chat/model'
import { PatchQueue, project } from '../../src/chat/patch'
import { applyPatch, validate } from '../../src/chat/protocol'
import { Session } from '../../src/chat/session'
import { createProviders } from '../../src/providers'

vi.mock('vscode', () => ({ l10n: { t: (s: string) => s } }))

it('tách messageId, kết thúc thought, giữ tool trước cập nhật một phần và thay plan', () => {
  const model = new Transcript(vi.fn())
  const content = { type: 'text' as const, text: 'a' }
  model.update({ sessionUpdate: 'agent_thought_chunk', content })
  for (const messageId of ['one', 'one', 'two']) model.update({ sessionUpdate: 'agent_message_chunk', content, messageId })
  model.update({ sessionUpdate: 'tool_call', toolCallId: 'tool', title: 'read', kind: 'read', rawInput: { hidden: true } })
  model.update({ sessionUpdate: 'tool_call_update', toolCallId: 'tool', rawOutput: '🌍'.repeat(outputLimit) })
  model.update({ sessionUpdate: 'tool_call_update', toolCallId: 'tool', status: 'failed' })
  for (const status of ['pending', 'completed'] as const) {
    model.update({ sessionUpdate: 'plan', entries: [{ content: 'test', status, priority: 'high' }] })
  }
  expect(model.items).toMatchObject([
    { kind: 'thinking', streaming: false }, { markdown: 'aa', streaming: false }, { markdown: 'a', streaming: false },
    { kind: 'tool', toolKind: 'read', title: 'read', status: 'failed' }, { kind: 'plan', entries: [{ status: 'completed' }] }
  ])
  const tool = model.items[3]
  if (tool.kind !== 'tool') throw Error()
  expect(Buffer.byteLength(tool.output!)).toBeLessThanOrEqual(outputLimit)
  expect(tool.output).toMatch(/^🌍+…$/u)
  expect(tool).not.toHaveProperty('rawInput')
})

it('patch gộp theo tab, bảo toàn thứ tự và che đường dẫn chia giữa hai chunk', () => {
  vi.useFakeTimers()
  const flush = vi.fn()
  const queue = new PatchQueue(flush)
  try {
    const model = new Transcript(i => queue.schedule('one', i))
    model.begin('hello')
    for (const text of ['OK /tmp/pri', 'vate/test']) {
      model.update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } })
    }
    queue.schedule('two', 0)
    vi.advanceTimersByTime(32)
    expect(flush).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(flush).toHaveBeenCalledWith(new Map([['one', new Set([0,1])], ['two', new Set([0])]]))
    const previous = applyPatch([], { tab: 'one', items: model.items.map(i => project(i, home)) })
    model.finish()
    const next = applyPatch(previous, { tab: 'one', items: [project(model.items[1], home)] })
    expect(previous[1]).toMatchObject({ streaming: true })
    expect(next[0]).toBe(previous[0])
    expect(next[1]).toMatchObject({ markdown: 'OK […]', streaming: false })
    queue.dispose()
    vi.advanceTimersByTime(100)
    expect(flush).toHaveBeenCalledTimes(1)
  } finally { vi.useRealTimers() }
})

it('từ chối payload kèm cwd, lựa chọn sai kiểu và kích thước không hợp lệ', () => {
  const tab = randomUUID()
  const msg = { tab, type: 'permission', id: '0', option: 1 }
  expect(validate(msg)).toBe(true)
  for (const bad of [null, { ...msg, cwd: home }, { ...msg, option: 1.5 }, { ...msg, option: '0' },
    { type: 'prompt', tab, text: ' ' }, { type: 'prompt', tab, text: 'a'.repeat(100001) },
    { type: 'close', tab: '../../' }, { type: 'new', env: {} }]) expect(validate(bad)).toBe(false)
})

it.each(['claude', 'codex', 'antigravity'] as const)('resolve CLI và cô lập env %s', async provider => {
  const adapter = createProviders(vi.fn(), vi.fn(), () => false,
    { isolatedAccounts: () => false, linkHomeEntries: () => [] }, () => false).get(provider)!
  const a = { ...account('demo', provider), isSystemDefault: provider === 'antigravity' }
  const path = join(home, 'bin', provider)
  vi.spyOn(adapter, 'detectCli').mockResolvedValueOnce(null).mockResolvedValue({ path, version: '1' })
  const prepare = vi.spyOn(adapter, 'prepareHome').mockResolvedValue()
  const signal = new AbortController().signal
  expect(await launchSpec(home, a, adapter, signal)).toBeUndefined()
  expect(prepare).not.toHaveBeenCalled()
  const spec = (await launchSpec(home, a, adapter, signal))!
  const env = childEnv(spec.env)
  expect(spec.env).toMatchObject(accountEnv(a, 'process'))
  if (provider === 'antigravity') {
    expect(spec).toMatchObject({ file: path, args: ['acp'] })
    expect(env.ELECTRON_RUN_AS_NODE).toBeUndefined()
    expect(env.CODEX_HOME).toBeUndefined()
    expect(env.CLAUDE_CONFIG_DIR).toBeUndefined()
    await expect(launchSpec(home, { ...a, isSystemDefault: false }, adapter, signal)).rejects.toThrow()
  } else {
    expect(spec.file).toBe(process.execPath)
    expect(spec.args).toEqual([join(home, 'dist', 'agents', provider + '.mjs')])
    expect(env.ELECTRON_RUN_AS_NODE).toBe('1')
    expect(env[provider === 'claude' ? 'CLAUDE_CODE_EXECUTABLE' : 'CODEX_PATH']).toBe(path)
    expect(env[provider === 'claude' ? 'CLAUDE_CONFIG_DIR' : 'CODEX_HOME']).toBe(a.homeDir)
  }
})

it('ACP hủy lúc chờ quyền, bỏ lựa chọn sai và không ghi payload', async () => {
  const trace = vi.fn()
  const observe = vi.fn()
  const host = new ChatHost(home, [], { read: vi.fn(), write: vi.fn(), confirm: vi.fn() })
  const session = new Session(host, vi.fn(), trace)
  session.start(Promise.resolve({ file: process.execPath, args: [resolve('test/fakes/acpAgent.mjs')], mode: 'default', env: {}, observe }))
  try {
    await vi.waitFor(() => expect(session.status).toBe('idle'), { timeout: 5000 })
    const turn = session.prompt('permission')
    await vi.waitFor(() => expect(session.status).toBe('permission'))
    const item = session.model.items.at(-1)!
    session.choose(item.id, 9)
    expect(session.status).toBe('permission')
    await session.cancel()
    await turn
    expect(session.status).toBe('idle')
    expect(session.model.items.at(-1)).toMatchObject({ kind: 'notice' })
    expect(session.model.items[Number(item.id)]).toMatchObject({ resolved: '' })
    const next = session.prompt('wait')
    await vi.waitFor(() => expect(session.model.items.at(-1)?.kind).toBe('thinking'))
    await session.dispose()
    await next
    expect(observe.mock.calls.map(([event]) => event.type)).toEqual(expect.arrayContaining(['initialize', 'open', 'update', 'turn']))
    expect(trace.mock.calls.filter(([line]) => line === '→ session/cancel')).toHaveLength(2)
    expect(JSON.stringify(trace.mock.calls)).not.toMatch(/c0-empty|fake-|blue boat|Thinking/)
  } finally { await session.dispose() }
})
