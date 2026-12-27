import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, it, vi } from 'vitest'
import { home, account } from './helpers'
import { agents, launchSpec, type AgentSink } from '../../src/chat/agents'
import { Session } from '../../src/chat/session'
import { project } from '../../src/chat/patch'
import { AntigravityAdapter } from '../../src/providers/antigravity/adapter'
import { canResume } from '../../src/core/terminalManager'

vi.mock('vscode', () => ({ l10n: { t: (s: string, value: string) => s.replace('{0}', value) } }))

const spec = () => agents.antigravity('', '', {})
const sink = (): AgentSink => ({ header: vi.fn(), login: vi.fn(), fail: vi.fn(), log: vi.fn(), usage: vi.fn(), put: vi.fn(), working: vi.fn(), received: vi.fn() })

async function withAgent(run: (session: Session) => Promise<void>, load?: string) {
  const session = new Session(home, vi.fn(), vi.fn())
  session.start(Promise.resolve({ ...spec(), file: process.execPath, args: [resolve('test/fakes/acpAgent.mjs')] }), load)
  try {
    await vi.waitFor(() => expect(session.status).toBe('idle'), { timeout: 5000 })
    await run(session)
  } finally { await session.dispose() }
}

it('M2 chặn ACP kể cả khi mở opt-in cô lập cho terminal v1', async () => {
  const adapter = new AntigravityAdapter({ isolatedAccounts: () => true, linkHomeEntries: () => [] })
  vi.spyOn(adapter, 'detectCli').mockResolvedValue({ path: join(home, 'agy'), version: '1.6.1' })
  vi.spyOn(adapter, 'prepareHome').mockResolvedValue()
  const a = account('isolated', 'antigravity')
  const signal = new AbortController().signal
  const sdk = vi.fn()
  await expect(launchSpec(home, a, adapter, signal, sdk)).rejects.toThrow()
  const system = await launchSpec(home, { ...a, homeDir: undefined, isSystemDefault: true }, adapter, signal, sdk)
  expect(system?.args).toEqual(['acp'])
  expect(system?.env).not.toHaveProperty('HOME')
  expect(system?.env.AGY_CLI_FORCE_FILE_TOKEN_STORAGE).toBeNull()
  expect(canResume('antigravity', 'valid-session')).toBe(false)
})

it('chỉ công bố tên gói hợp lệ từ new/load, không chuyển tier id hay URI', () => {
  const agent = spec()
  const out = sink()
  for (const file of ['agy-main', 'agy-load']) {
    const rows = readFileSync(resolve('test/fixtures/chat', file + '.jsonl'), 'utf8')
      .trim().split('\n').map(line => JSON.parse(line))
    const { result } = rows.find(r => r.direction === 'agent' && r.message.id === 2).message
    agent.observe!({ type: 'open', result, cwd: home }, out)
    expect(out.usage).toHaveBeenLastCalledWith({ plan: 'Antigravity Starter Quota' })
    expect(out.put).not.toHaveBeenCalled()
  }
  agent.observe!({ type: 'open', result: { _meta: { antigravity: { tier: { name: 'https://invalid.test' } } } }, cwd: home }, out)
  expect(out.usage).toHaveBeenCalledTimes(2)
})

it('load phát lại, chọn model và mode an toàn, tách context C0 khỏi hạn mức', () =>
  withAgent(async s => {
    expect(s.model.items).toMatchObject([{ kind: 'user' }, { kind: 'assistant', markdown: 'blue boat', streaming: false }])
    expect(s.header.modes?.map(m => m.id)).toEqual(['default', 'plan'])
    await s.configure({ mode: 'plan' })
    await s.configure({ mode: 'accept-edits' })
    expect(s.header.mode).toBe('plan')
    await s.configure({ id: 'model', value: 'large' })
    expect(s.header.model).toBe('large')
    await s.configure({ mode: 'default' })
    await s.prompt('agy-replay')
    expect(s.header).toMatchObject({ mode: 'default', image: true, model: 'gemini-4-hydrogen',
      context: { used: 12670, size: 1048576 } })
    expect(s.header.commands.map(c => c.name)).toContain('usage')
    expect(s.header).not.toHaveProperty('windows')
    expect(s.model.items.at(-1)).toMatchObject({ markdown: 'blue boat', streaming: false })
  }, 'fake-1'))

it('không steer khi chờ quyền, chỉ gửi sau end_turn dù tool failed, hủy thì bỏ lượt chờ', () =>
  withAgent(async s => {
    const turn = s.prompt('permission')
    s.enqueue('agy-replay')
    await vi.waitFor(() => expect(s.status).toBe('permission'))
    const card = s.model.items.at(-1)!
    if (card.kind !== 'permission') throw Error()
    expect(s.hasQueuedPrompt).toBe(true)
    expect(s.model.items.filter(i => i.kind === 'user')).toHaveLength(1)
    await s.choose(card.id, card.options.findIndex(o => o.kind === 'reject_once'))
    await turn
    expect(s.model.items.find(i => i.kind === 'permission')).toMatchObject({ resolved: 'deny' })
    expect(s.model.items.find(i => i.kind === 'tool')).toMatchObject({ status: 'failed' })
    expect(s.model.items.slice(-2)).toMatchObject([{ kind: 'user', text: 'agy-replay' }, { markdown: 'blue boat' }])
    const pending = s.prompt('wait')
    s.enqueue('agy-access')
    await vi.waitFor(() => expect(s.model.items.at(-1)?.kind).toBe('thinking'))
    await s.cancel()
    await pending
    expect(s.status).toBe('idle')
    expect(s.hasQueuedPrompt).toBe(false)
    expect(s.model.items.filter(i => i.kind === 'user')).toHaveLength(3)
  }))

it('gộp update_steps từng phần và subagent patch, không nhầm hoàn tất launch với kết quả con', () =>
  withAgent(async s => {
    await s.prompt('agy-plan')
    expect(s.model.items).toMatchObject([
      { kind: 'user' },
      { kind: 'plan', entries: [
        { content: 'Check', status: 'completed' }, { content: 'Skipped · Lint', status: 'pending' },
        { content: 'Failed · Build', status: 'pending' }, { content: 'Test', status: 'in_progress' }
      ] },
      { kind: 'subagent', name: 'Reviewer', task: 'Review tests', state: 'idle' }
    ])
    await s.prompt('agy-launch')
    expect(s.model.items.at(-1)).toMatchObject({ kind: 'subagent', name: 'Reviewer', state: 'unknown' })
    expect(JSON.stringify(s.model.items.map(i => project(i, home)))).not.toMatch(/private-|private detail|Prompt/)
  }))

it.each(['agy-access', 'agy-sign-in', 'agy-legacy'])('ngắt phiên và chỉ hiện auth cho %s', scenario =>
  withAgent(async s => {
    await s.prompt(scenario)
    expect(s.status).toBe('failed')
    expect(s.model.items).toMatchObject([{ kind: 'user' }, { kind: 'auth', state: 'unauthenticated' }])
  }))

it('lỗi eligibility khi load không kèm lỗi khôi phục chung', async () => {
  const s = new Session(home, vi.fn(), vi.fn())
  s.start(Promise.resolve({ ...spec(), file: process.execPath, args: [resolve('test/fakes/acpAgent.mjs')] }), 'fake-11')
  try {
    await vi.waitFor(() => expect(s.status).toBe('failed'))
    expect(s.model.items.filter(i => i.kind === 'error')).toMatchObject([
      { message: expect.stringContaining('not eligible'), retryable: false }
    ])
  } finally { await s.dispose() }
})

it.each(['agy-eligibility', 'agy-notice'])('phân biệt eligibility với login và che chi tiết %s', scenario =>
  withAgent(async s => {
    await s.prompt(scenario)
    expect(s.model.items.filter(i => i.kind === 'error')).toHaveLength(1)
    expect(s.model.items).toContainEqual(expect.objectContaining({ kind: 'error', retryable: false,
      message: expect.stringContaining('not eligible') }))
    expect(JSON.stringify(s.model.items)).not.toMatch(/https|sign in|Eligibility check failed|Your current account is not eligible|auth|Verify your account/)
  }))

it('agy chỉ nhận mode plan đã duyệt trên thẻ switch_mode', () => withAgent(async s => {
  const turn = s.prompt('agy-switch')
  await vi.waitFor(() => expect(s.status).toBe('permission'))
  const item = s.model.items.at(-1)!
  if (item.kind !== 'permission') throw Error()
  expect(item.options.map(o => o.optionId)).toEqual(['allow', 'deny'])
  await s.choose(item.id, 0)
  await turn
  expect(s.status).toBe('idle')
  expect(s.header.mode).toBe('plan')
  await s.prompt('ui-header')
  expect(s.status).toBe('idle')
}))

it('forks after the response before a message, because agy has no cursors', async () => {
  const team = { agents: () => '', propose: () => ({ error: '' }), read: () => '', problems: () => '', openFiles: () => '', terminals: () => '' }
  const request = vi.fn()
  const start = async (fork?: { sessionId: string; at: string }) => {
    const session = new Session(home, vi.fn(), request, vi.fn(), undefined, team)
    session.start(Promise.resolve({ ...spec(), file: process.execPath, args: [resolve('test/fakes/acpAgent.mjs')] }), undefined, undefined, fork)
    await vi.waitFor(() => expect(session.status).toBe('idle'), { timeout: 5000 })
    return session
  }
  const original = await start()
  const { model } = original
  const say = (messageId: string) => model.update({ sessionUpdate: 'agent_message_chunk', messageId, content: { type: 'text', text: 'ok' } })
  model.begin('one')
  say('step-1')
  say('step-3')
  model.begin('two')
  // A turn without a response has no place to fork at.
  model.begin('three')
  expect(model.items.map(item => 'fork' in item && item.fork)).toEqual([true, false, false, true, false])
  expect(model.marks.get(3)).toEqual({ cursor: 'step-3' })
  const copy = await start({ sessionId: original.sessionId!, at: 'step-3' })
  expect(request).toHaveBeenCalledWith('→ session/fork')
  expect(copy.sessionId).not.toBe(original.sessionId)
  expect(copy.model.items).toMatchObject([{ kind: 'user' }, { kind: 'assistant' }])
  await original.dispose()
  await copy.dispose()
})
