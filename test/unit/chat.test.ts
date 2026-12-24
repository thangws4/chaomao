import { writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { join, resolve } from 'node:path'
import { expect, it, vi } from 'vitest'
import { account, home } from './helpers'
import { accountEnv, childEnv } from '../../src/core/env'
import { agents, launchSpec, OutdatedClaude } from '../../src/chat/agents'
import { outputLimit, Transcript } from '../../src/chat/model'
import { PatchQueue, project } from '../../src/chat/patch'
import { applyPatch, validate } from '../../src/chat/protocol'
import { Session } from '../../src/chat/session'
import { createProviders } from '../../src/providers'

vi.mock('vscode', () => ({ l10n: { t: (s: string) => s } }))

const sdk = vi.fn(async () => '/sdk/sdk.mjs')
const providers = () => createProviders(vi.fn(), vi.fn(), () => false,
  { isolatedAccounts: () => false, linkHomeEntries: () => [] }, () => false)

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

it('patch gộp theo tab, bảo toàn thứ tự và giữ nguyên đường dẫn chia giữa hai chunk', () => {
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
    expect(next[1]).toMatchObject({ markdown: 'OK /tmp/private/test', streaming: false })
    queue.dispose()
    vi.advanceTimersByTime(100)
    expect(flush).toHaveBeenCalledTimes(1)
  } finally { vi.useRealTimers() }
})

it('từ chối payload kèm cwd, lựa chọn sai kiểu và kích thước không hợp lệ', () => {
  const tab = randomUUID()
  const msg = { tab, type: 'permission', id: '0', option: 1 }
  expect(validate(msg)).toBe(true)
  expect(validate({ type: 'resume', tab, sessionId: 'forged' })).toBe(false)
  expect(validate({ type: 'login', tab, cwd: home })).toBe(false)
  for (const bad of [null, { ...msg, cwd: home }, { ...msg, option: 1.5 }, { ...msg, option: '0' },
    { type: 'prompt', tab, text: ' ' }, { type: 'prompt', tab, text: 'a'.repeat(100001) },
    { type: 'close', tab: '../../' }, { type: 'new', env: {} }]) expect(validate(bad)).toBe(false)
})

it.each(['claude', 'codex', 'antigravity'] as const)('resolve CLI và cô lập env %s', async provider => {
  const forbidden = ['ORCA_AGENT_HOOK_TOKEN', 'orca_runtime', 'ASTRA_CODEX_HOME', 'CLAUDECODE',
    'CLAUDE_CODE_PLUGIN_DIRS', 'CLAUDE_CODE_SSE_PORT', 'CODEX_THREAD_ID', 'DEFAULT_AUTH_REQUEST',
    'APP_SERVER_LOGS', 'CLAUDE_AGENT_LOGS', 'CODEX_CONFIG', 'INITIAL_AGENT_MODE']
  // The tests may run inside a session of this extension, which sets these for its own CLI.
  const launcher = ['ELECTRON_RUN_AS_NODE', 'CLAUDE_CODE_EXECUTABLE', 'CODEX_PATH']
  for (const name of [...forbidden, ...launcher]) vi.stubEnv(name, 'inherited')
  const adapter = providers().get(provider)!
  const a = { ...account('demo', provider), isSystemDefault: provider === 'antigravity' }
  const path = join(home, 'bin', provider)
  vi.spyOn(adapter, 'detectCli').mockResolvedValueOnce(null).mockResolvedValue({ path, version: '2.1.327' })
  const prepare = vi.spyOn(adapter, 'prepareHome').mockResolvedValue()
  const signal = new AbortController().signal
  sdk.mockClear()
  expect(await launchSpec(home, a, adapter, signal, sdk)).toBeUndefined()
  expect(sdk).not.toHaveBeenCalled()
  expect(prepare).not.toHaveBeenCalled()
  const spec = (await launchSpec(home, a, adapter, signal, sdk))!
  const env = childEnv(spec.env)
  if (provider === 'codex') expect(spec.notice).toMatch(/0\.179/)
  for (const name of forbidden) expect(Object.hasOwn(env, name)).toBe(false)
  const own: Record<string, string> = provider === 'antigravity' ? {} :
    { ELECTRON_RUN_AS_NODE: '1', [provider === 'claude' ? 'CLAUDE_CODE_EXECUTABLE' : 'CODEX_PATH']: path }
  for (const name of launcher) expect(env[name]).toBe(own[name])
  expect(env.CHAOMAO_CLAUDE_SDK).toBe(provider === 'claude' ? '/sdk/sdk.mjs' : undefined)
  expect(sdk).toHaveBeenCalledTimes(provider === 'claude' ? 1 : 0)
  expect(spec.env).toMatchObject({ ...accountEnv(a, 'process'), ...own })
  if (provider === 'antigravity') {
    expect(spec).toMatchObject({ file: path, args: ['acp'] })
    expect(env.CODEX_HOME).toBeUndefined()
    expect(env.CLAUDE_CONFIG_DIR).toBeUndefined()
    await expect(launchSpec(home, { ...a, isSystemDefault: false }, adapter, signal, sdk)).rejects.toThrow()
  } else {
    expect(spec.file).toBe(process.execPath)
    expect(spec.args).toEqual([join(home, 'dist', 'agents', provider + '.mjs')])
    expect(env[provider === 'claude' ? 'CLAUDE_CONFIG_DIR' : 'CODEX_HOME']).toBe(a.homeDir)
  }
})

it('ACP hủy lúc chờ quyền, bỏ lựa chọn sai và không ghi payload', async () => {
  const trace = vi.fn()
  const observe = vi.fn()
  const session = new Session(home, vi.fn(), trace)
  session.start(Promise.resolve({ file: process.execPath, args: [resolve('test/fakes/acpAgent.mjs')], mode: 'default', env: {}, observe }))
  try {
    await vi.waitFor(() => expect(session.status).toBe('idle'), { timeout: 5000 })
    const turn = session.prompt('permission')
    await vi.waitFor(() => expect(session.status).toBe('permission'))
    const item = session.model.items.at(-1)!
    await session.choose(item.id, 9)
    expect(session.status).toBe('permission')
    await session.cancel()
    await turn
    expect(session.status).toBe('idle')
    expect(session.model.items.at(-1)).toMatchObject({ kind: 'notice' })
    expect(session.model.items[Number(item.id)]).toMatchObject({ resolved: '' })
    const next = session.prompt('wait')
    await vi.waitFor(() => expect(session.model.items.at(-1)?.kind).toBe('thinking'))
    session.enqueue('must-not-run')
    await session.dispose()
    await next
    expect(session.model.items.filter(i => i.kind === 'user')).toHaveLength(2)
    expect(observe.mock.calls.map(([event]) => event.type)).toEqual(expect.arrayContaining(['initialize', 'open', 'update', 'turn']))
    expect(trace.mock.calls.filter(([line]) => line === '→ session/cancel')).toHaveLength(2)
    expect(observe.mock.calls.filter(([e]) => e.method?.includes('auth/status_update'))).toHaveLength(2)
    expect(JSON.stringify(trace.mock.calls)).not.toMatch(/private-|c0-empty|fake-|blue boat|Thinking|outside/)
  } finally { await session.dispose() }
})

async function withAgent(test: (session: Session) => Promise<void>, provider: keyof typeof agents = 'antigravity') {
  const session = new Session(home, vi.fn(), vi.fn())
  session.start(Promise.resolve({ ...agents[provider]('', '', {}), file: process.execPath,
    args: [resolve('test/fakes/acpAgent.mjs')], env: {} }))
  try {
    await vi.waitFor(() => expect(session.status).toBe('idle'))
    await test(session)
  } finally { await session.dispose() }
}

it('từ chối RPC fs và terminal, nhận liên kết và chuyển steps, lỗi retry thành item', () => withAgent(async s => {
  await s.prompt('read')
  expect(s.model.items.at(-1)).toMatchObject({ markdown: 'sample.txt:2' })
  await s.prompt('agy-steps')
  expect(s.model.items.at(-1)).toMatchObject({ kind: 'plan', entries: [{ content: 'Check', status: 'completed' }] })
  await s.prompt('codex-retry')
  expect(s.model.items.some(i => i.kind === 'error')).toBe(false)
}))

it('Codex báo đang kết nối lại thay vì để lại một lỗi trong hội thoại', () => withAgent(async s => {
  await s.prompt('codex-retry')
  expect(s.header.reconnecting).toBeUndefined()
  expect(s.model.items.some(i => i.kind === 'error')).toBe(false)
  expect(JSON.stringify(s.model.items)).not.toContain('private detail')
}, 'codex'))

it('dừng lượt im lặng rồi nhờ agent làm tiếp, tin nhắn chờ được gửi sau đó', () => withAgent(async s => {
  const users = () => s.model.items.filter(i => i.kind === 'user').map(i => i.text)
  await s.nudge()
  expect(users()).toEqual([])
  void s.prompt('wait')
  await vi.waitFor(() => expect(s.status).toBe('running'))
  s.enqueue('later')
  void s.nudge()
  void s.nudge()
  await vi.waitFor(() => expect(users()).toEqual(['wait', 'Continue where you left off.', 'later']))
  // A normal stop does not ask the agent to go on.
  await vi.waitFor(() => expect(s.status).toBe('idle'))
  void s.prompt('wait')
  await vi.waitFor(() => expect(s.status).toBe('running'))
  await s.cancel()
  await vi.waitFor(() => expect(s.status).toBe('idle'))
  expect(users()).toHaveLength(4)
}))

it('đóng card khi agent rút yêu cầu và chỉ gửi lượt chờ sau response cũ', () => withAgent(async s => {
  const turn = s.prompt('withdraw')
  s.enqueue('next')
  expect(s.hasQueuedPrompt).toBe(true)
  await turn
  expect(s.status).toBe('idle')
  expect(s.model.items).toContainEqual(expect.objectContaining({ kind: 'permission', resolved: '' }))
  expect(s.model.items.filter(i => i.kind === 'user').map(i => i.text)).toEqual(['withdraw', 'next'])
  expect(s.model.items.at(-1)).toMatchObject({ markdown: 'blue boat' })
}))

it('yêu cầu xác nhận riêng cho execpolicy, trả đúng allow_once khi người dùng đổi lựa chọn', () => withAgent(async s => {
  const turn = s.prompt('allow')
  await vi.waitFor(() => expect(s.status).toBe('permission'))
  const item = s.model.items.at(-1)!
  const confirm = vi.fn(async () => false)
  await s.choose(item.id, 1, confirm)
  expect(confirm).toHaveBeenCalledOnce()
  expect(s.status).toBe('permission')
  await s.choose(item.id, 0)
  await turn
  const visible = project(s.model.items.at(-1)!, home)
  expect(visible).toMatchObject({ kind: 'tool', toolKind: 'edit', status: 'completed',
    diffs: [{ path: 'sample.txt', added: 1, removed: 1 }] })
  if (visible.kind !== 'tool') throw Error()
  expect(s.model.diffs.get(visible.diffs![0].diffId)).toMatchObject({ oldText: 'one', newText: 'two' })
  expect(JSON.stringify(visible)).not.toMatch(/oldText|newText/)
}))

it.each(['auth', 'signed-out'])('yêu cầu đăng nhập khi nhận %s', scenario => withAgent(async s => {
  await s.prompt(scenario)
  expect(s.status).toBe('failed')
  expect(s.model.items.at(-1)).toMatchObject({ kind: 'auth', state: 'unauthenticated' })
}))

it('ngắt phiên khi agent chuyển sang auto trong lượt', () => withAgent(async s => {
  await s.prompt('mode')
  expect(s.status).toBe('failed')
  expect(s.model.items.at(-1)).toMatchObject({ kind: 'error', retryable: false })
}))

it.skipIf(process.platform === 'win32')('báo thiếu node trước khi npm shim chạy --version', async () => {
  const adapter = providers().get('codex')!
  await writeFile(join(home, 'codex'), '#!/usr/bin/env node\n', { mode: 0o700 })
  const detect = vi.spyOn(adapter, 'detectCli')
  vi.stubEnv('PATH', home)
  const session = new Session(home, vi.fn(), vi.fn())
  try {
    session.start(launchSpec(home, account('demo', 'codex'), adapter, session.lifetime.signal, sdk))
    await vi.waitFor(() => expect(session.status).toBe('failed'))
    expect(session.model.items[0]).toMatchObject({ message: expect.stringMatching(/node.*PATH/) })
    expect(detect).not.toHaveBeenCalled()
  } finally { await session.dispose() }
})

it('chặn Claude Code cũ trước khi chuẩn bị home', async () => {
  const adapter = providers().get('claude')!
  vi.spyOn(adapter, 'detectCli').mockResolvedValue({ path: join(home, 'claude'), version: '2.1.326' })
  const prepare = vi.spyOn(adapter, 'prepareHome')
  await expect(launchSpec(home, account(), adapter, new AbortController().signal, sdk)).rejects.toBeInstanceOf(OutdatedClaude)
  expect(prepare).not.toHaveBeenCalled()
})

it('chỉ gửi diff trong cwd, lọc trước khi cắt, giới hạn cả dòng và byte', () => {
  const model = new Transcript(vi.fn())
  const diff = (path: string, oldText: string, newText: string) => ({ type: 'diff' as const, path, oldText, newText })
  const before = 'a\nb\nc\n'
  const after = 'd\ne\nf\n'
  model.update({ sessionUpdate: 'tool_call', toolCallId: 'a', title: 'edit', content: [
    diff('../outside', '', 'outside'),
    diff('ok', before + 'old\n' + after, before + 'new\n' + after),
    diff('size', '', '界'.repeat(1400)),
    diff('length', '', 'row\n'.repeat(41)),
    diff('safe', '', 'password = ' + 'x'.repeat(5000))
  ] })
  const visible = project(model.items[0], home)
  if (visible.kind !== 'tool') throw Error()
  expect(visible.diffs?.map(d => d.path)).toEqual(['ok', 'size', 'length', 'safe'])
  const [change, large, long, safe] = visible.diffs!.map(d => d.preview!)
  expect(change.lines.map(l => [l.line, l.kind, l.text])).toEqual([
    [2, 'context', 'b'], [3, 'context', 'c'], [4, 'remove', 'old'], [4, 'add', 'new'],
    [5, 'context', 'd'], [6, 'context', 'e']
  ])
  expect(large).toEqual({ lines: [{ line: 1, kind: 'add', text: '界'.repeat(240) + '…' }], truncated: true })
  expect(long.lines).toHaveLength(40)
  expect(long.truncated).toBe(true)
  expect(safe.lines[0].text).toBe('[redacted]')
  const old = visible.diffs![0].diffId
  model.update({ sessionUpdate: 'tool_call_update', toolCallId: 'a', content: [diff('ok', '', 'replacement')] })
  expect(model.diffs.has(old)).toBe(false)
  expect(JSON.stringify(project(model.items[0], home))).toContain('replacement')
})

it('loại preview sai cấu trúc và vẫn giữ chỉ số diff an toàn', () => {
  for (const row of [
    { line: 1, kind: 'invalid', text: '' },
    { line: 0, kind: 'add', text: '' },
    { line: 1, kind: 'add', text: 'a\nb' },
    { line: 1, kind: 'remove', text: '', raw: 'unexpected' }
  ]) {
    const item = { kind: 'tool', id: '0', toolKind: 'edit', status: 'completed', title: 'edit', locations: [],
      diffs: [{ diffId: '0-0', path: 'a', added: 1, removed: 0, preview: { lines: [row], truncated: false } }] }
    const patch = { tab: 'a', items: [item] } as Parameters<typeof applyPatch>[1]
    const [result] = applyPatch([], patch)
    expect(result).toMatchObject({ diffs: [{ path: 'a', preview: undefined }] })
  }
})

it('ẩn preview tệp nhạy cảm và che mẫu bí mật trong cả hai phía của diff', () => {
  const model = new Transcript(vi.fn())
  const hidden = ['dir/.env.local', '.env', 'cert.PEM', 'server.key', '.ssh/id_rsa.pub', '.npmrc', 'credentials.json']
  const values = ['AWS_SECRET_ACCESS_KEY=', 'AWS_ACCESS_KEY_ID=', 'sk_live_', 'xoxb-', 'glpat-', 'github_pat_',
    'PRIVATE_KEY_B64=', 'password = ', 'Authorization: Bearer '].map(prefix => prefix + 'synthetic')
  values.push('postgres://test:synthetic@localhost/test')
  model.update({ sessionUpdate: 'tool_call', toolCallId: 'a', title: 'edit', content: [
    ...hidden.map(path => ({ type: 'diff' as const, path, newText: 'synthetic' })),
    { type: 'diff', path: 'config', oldText: values.slice(0, 4).join('\n'), newText: values.slice(4).join('\n') },
    { type: 'diff', path: 'long', newText: ('界'.repeat(239) + '🌍\n').repeat(30) }
  ] })
  const item = project(model.items[0], home)
  if (item.kind !== 'tool') throw Error()
  expect(JSON.stringify(item)).not.toContain('synthetic')
  expect(item.diffs?.slice(0, hidden.length).map(d => [d.path, d.added, d.preview, model.diffs.has(d.diffId)]))
    .toEqual(hidden.map(path => [path, 1, undefined, true]))
  expect(item.diffs?.at(-2)?.preview?.lines.filter(l => l.text.includes('[redacted]'))).toHaveLength(10)
  const long = item.diffs!.at(-1)!.preview!
  expect(long.lines[0].text).toBe('界'.repeat(239) + '…')
  expect(long.lines.length).toBeLessThan(30)
  expect(Buffer.byteLength(JSON.stringify(long))).toBeLessThanOrEqual(16384)
})
