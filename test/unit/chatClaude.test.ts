import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { home } from './helpers'
import { checkClaude, claude, OutdatedClaude } from '../../src/chat/agents/claude'
import { Session } from '../../src/chat/session'
import type { AgentSink } from '../../src/chat/agents'
import type { TabUsage } from '../../src/chat/protocol'

vi.mock('vscode', () => ({ l10n: { t: (s: string) => s } }))

afterEach(() => vi.restoreAllMocks())

function hooks() {
  const spec = claude('', '', {})
  const sink = { usage: vi.fn<AgentSink['usage']>(), header: vi.fn(), put: vi.fn(), login: vi.fn(), fail: vi.fn() }
  const notification = (method: string, params: unknown) => spec.observe!({ type: 'notification', method, params }, sink)
  const rate = (info: unknown) => spec.observe!({ type: 'update', update: {
    sessionUpdate: 'usage_update', used: 123, size: 1000, _meta: { '_claude/rateLimit': info }
  } }, sink)
  return { spec, sink, notification, rate }
}

it('chặn phiên bản chưa đạt 2.1.327, kể cả prerelease và chuỗi không xác định', () => {
  for (const version of ['2.1', 'bad', '2.0.999', '2.1.327-rc.1']) expect(() => checkClaude(version)).toThrow(OutdatedClaude)
  for (const version of ['2.1.327', '2.1.353', '2.2.0', '3.0.0']) expect(() => checkClaude(version)).not.toThrow()
})

it('đọc đúng hai thang đo C0, không cộng chi phí tool hay subagent vào context', () => {
  vi.spyOn(Date, 'now').mockReturnValue(1797800000000)
  const { spec, sink, notification } = hooks()
  for (const line of readFileSync('test/fixtures/chat/claude-perm.jsonl', 'utf8').trim().split('\n')) {
    const { direction, message } = JSON.parse(line)
    if (direction !== 'agent') continue
    if (message.method === 'session/update') spec.observe!({ type: 'update', update: message.params.update }, sink)
    else if (message.method) notification(message.method, message.params)
    else if (message.result?.stopReason) spec.observe!({ type: 'turn', result: message.result }, sink)
  }
  expect(sink.usage).toHaveBeenCalledTimes(2)
  for (const [snapshot] of sink.usage.mock.calls) {
    expect(snapshot.windows).toMatchObject([
      { key: 'five_hour', windowMinutes: 300, usedPercent: 30, resetsAt: 1797810000000 },
      { key: 'seven_day', windowMinutes: 10080, usedPercent: 88, resetsAt: 1797811200000 }
    ])
  }
  expect(sink.header).toHaveBeenLastCalledWith({ context: { used: 16150, size: 1000000 } })
  spec.observe!({ type: 'turn', result: { stopReason: 'end_turn',
    _meta: { quota: { token_count: { totalTokens: 17000 }, model_usage: [{ token_count: { totalTokens: 40000 } }] } } } }, sink)
  spec.observe!({ type: 'turn', result: { stopReason: 'cancelled' } }, sink)
  expect(sink.header).toHaveBeenLastCalledWith({ context: { used: 17000, size: 1000000 } })
})

it('giữ cửa sổ khác khi chỉ nhận một phần, cách ly các phiên và bỏ dữ liệu riêng', () => {
  vi.spyOn(Date, 'now').mockReturnValue(1797800000000)
  const { sink, notification, rate } = hooks()
  notification('_auth/status_update', { authStatus: { kind: 'account', label: 'private', account: { plan: 'max' } } })
  notification('auth/status_update', { state: 'authenticated', accounts: [
    { active: false, _meta: { claudeCode: { kind: 'account', plan: 'team' } } },
    { active: true, _meta: { claudeCode: { kind: 'account', plan: 'pro' } } }
  ] })
  notification('_auth/status_update', { authStatus: { kind: 'account', account: { plan: 'private' } } })
  notification('quota/status_update', { pools: [null, { poolId: 'seven_day_opus', label: 'private',
    meters: [{ meterId: 'seven_day', usedPercent: 0.8 }] }] })
  notification('quota/status_update', { pools: [] })
  rate({ rateLimitType: 'five_hour', utilization: 0.125, resetsAt: 1797810000000,
    unifiedWindows: { private: { utilization: 1 }, seven_day: { utilization: -1 } } })
  rate({ rateLimitType: 'five_hour', utilization: NaN })
  expect(sink.usage.mock.calls.map(([v]) => v)).toEqual([
    { plan: 'max' }, { plan: 'pro' }, { windows: [expect.objectContaining({ usedPercent: 0.8 })] },
    { windows: [expect.objectContaining({ key: 'five_hour', usedPercent: 12.5, resetsAt: 1797810000000 }),
      expect.objectContaining({ key: 'seven_day_opus', usedPercent: 0.8 })] }
  ])
  const other = hooks()
  other.rate({ rateLimitType: 'seven_day', utilization: 0 })
  expect(other.sink.usage.mock.calls[0][0].windows).toMatchObject([{ key: 'seven_day', usedPercent: 0 }])
})

it('không coi overage bị khóa là hết quota và không nhân đôi lỗi JSON-RPC', () => {
  const { spec, sink, rate } = hooks()
  const finish = () => spec.observe!({ type: 'turn', result: { stopReason: 'end_turn' } }, sink)
  rate({ status: 'allowed_warning', overageStatus: 'rejected' })
  finish()
  rate({ status: 'rejected', isUsingOverage: true })
  finish()
  rate({ status: 'rejected' })
  spec.observe!({ type: 'error', phase: 'prompt', error: { code: -32003 } }, sink)
  finish()
  expect(sink.put).not.toHaveBeenCalled()
  rate({ status: 'rejected' })
  finish()
  finish()
  expect(sink.put).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    kind: 'error', message: expect.stringContaining('tài khoản khác')
  }))
})

it('dừng nếu nguồn API key ghi đè đăng nhập bằng gói Claude', () => {
  const { sink, notification } = hooks()
  notification('_auth/status_update', { authStatus: { kind: 'api_key', detail: 'private', account: { plan: 'pro' } } })
  expect(sink.login).not.toHaveBeenCalled()
  expect(sink.fail).toHaveBeenCalledWith(expect.stringContaining('API key'))
  expect(sink.usage).not.toHaveBeenCalled()
  expect(JSON.stringify(sink.put.mock.calls)).not.toContain('private')
})

async function withClaude(run: (s: Session, reports: TabUsage[], trace: string[]) => Promise<void>, load?: string) {
  const reports: TabUsage[] = [], trace: string[] = []
  const session = new Session(home, vi.fn(), line => trace.push(line), value => reports.push(value))
  const agent = claude('', '', {})
  session.start(Promise.resolve({ ...agent, args: [resolve('test/fakes/acpAgent.mjs')], env: {} }), load)
  try {
    await vi.waitFor(() => expect(session.status).toBe('idle'), { timeout: 5000 })
    await run(session, reports, trace)
    expect(JSON.stringify([session.model.items, session.header, reports, trace])).not.toMatch(/private/)
  } finally { await session.dispose() }
}

it('mở, chọn đúng model và mode quảng bá, hủy rồi load phiên ở default', async () => {
  let id: string | undefined
  await withClaude(async (s, reports, trace) => {
    id = s.sessionId
    expect(s.header.mode).toBe('default')
    expect(s.header.modes?.map(o => o.id)).toEqual(['default', 'plan'])
    for (const mode of ['auto', 'acceptEdits', 'bypassPermissions']) await s.configure({ mode })
    await s.configure({ id: 'model', value: 'unlisted' })
    expect(trace.filter(t => t.includes('session/set'))).toEqual(['→ session/set_mode'])
    await s.configure({ mode: 'plan' })
    await s.configure({ id: 'model', value: 'large' })
    const turn = s.prompt('wait')
    await vi.waitFor(() => expect(s.model.items.at(-1)?.kind).toBe('thinking'))
    await s.cancel()
    await turn
    expect(s.status).toBe('idle')
    expect(s.header).toMatchObject({ mode: 'plan', model: 'large' })
    expect(reports).toContainEqual({ plan: 'pro' })
    expect(trace).toContain('→ session/cancel')
  })
  await withClaude(async (s, _reports, trace) => {
    expect(trace).toContain('→ session/load')
    expect(s.sessionId).toBe(id)
    expect(s.header.mode).toBe('default')
    expect(s.model.items).toContainEqual(expect.objectContaining({ kind: 'assistant', markdown: 'blue boat' }))
  }, id)
})

it.each([
  ['claude-once', 'allow_once', 'completed'], ['claude-always', 'allow_always', 'completed'],
  ['claude-reject', 'reject_once', 'failed']
])('trả optionId gốc cho %s và đợi xác nhận riêng khi cần', (prompt, kind, status) => withClaude(async s => {
  const turn = s.prompt(prompt)
  await vi.waitFor(() => expect(s.status).toBe('permission'))
  const card = s.model.items.at(-1)!
  if (card.kind !== 'permission') throw Error()
  const index = card.options.findIndex(o => o.kind === kind)
  expect(index).toBeGreaterThanOrEqual(0)
  if (kind === 'allow_always') {
    await s.choose(card.id, index, async () => false)
    expect(s.status).toBe('permission')
  }
  await s.choose(card.id, index, async () => true)
  await turn
  expect(s.status).toBe('idle')
  expect(s.model.items.find(i => i.kind === 'tool')).toMatchObject({ status })
  expect(s.header.commands?.map(c => c.name)).toContain('compact')
}))

it('gộp Agent và lifecycle con theo ID, giữ task khi chỉ đổi trạng thái', () => withClaude(async s => {
  await s.prompt('claude-child')
  expect(s.model.items.slice(1)).toEqual([
    { id: '1', kind: 'subagent', name: 'Explore', task: 'Trace', state: 'completed' },
    { id: '2', kind: 'subagent', name: 'Plan', task: 'Outline', state: 'cancelled' },
    { id: '3', kind: 'subagent', name: 'Search', task: 'Read', state: 'failed' }
  ])
}))

it('phân loại quota từ mã và data kể cả khi message không nói tới quota', () => withClaude(async (s, reports) => {
  for (const prompt of ['claude-limit', 'claude-quota']) {
    await s.prompt(prompt)
    expect(s.model.items.at(-1)).toMatchObject({ kind: 'error', message: expect.stringContaining('tài khoản khác') })
  }
  expect(reports.at(-1)?.windows).toMatchObject([{ key: 'five_hour', usedPercent: 100 }])
}))

it('dừng cả khi chỉ nhận trạng thái đăng xuất của extension Claude', () => withClaude(async s => {
  await s.prompt('claude-logout')
  expect(s.status).toBe('failed')
  expect(s.model.items.at(-1)).toMatchObject({ kind: 'auth' })
}))

it('chỉ cho vào plan và trở về default khi người dùng chọn đúng quyền', () => withClaude(async s => {
  for (const [prompt, choice, target] of [['claude-enter', 'allow-once', 'plan'], ['claude-exit', 'exit-plan-default', 'default']]) {
    const turn = s.prompt(prompt)
    await vi.waitFor(() => expect(s.status).toBe('permission'))
    const item = s.model.items.at(-1)!
    if (item.kind !== 'permission') throw Error()
    expect(item.options.map(o => o.optionId)).toEqual([choice, 'reject'])
    await s.choose(item.id, 0)
    await turn
    expect(s.model.items[Number(item.id)]).toMatchObject({ resolved: choice })
    expect(s.header.mode).toBe(target)
    expect(s.status).toBe('idle')
  }
}))

it('ẩn quyền ghi lâu dài có thể bật acceptEdits cho NotebookEdit không mang tên tool', () => withClaude(async s => {
  const turn = s.prompt('claude-notebook')
  await vi.waitFor(() => expect(s.status).toBe('permission'))
  const item = s.model.items.at(-1)!
  if (item.kind !== 'permission') throw Error()
  expect(item.options.map(o => o.optionId)).toEqual(['allow-once', 'reject'])
  await s.choose(item.id, 0)
  await turn
  expect(s.status).toBe('idle')
  expect(s.header.mode).toBe('default')
}))

it.each([['claude-enter', 1], ['claude-mismatch', 0]] as const)('ngắt phiên nếu đổi mode trái quyết định %s', (prompt, option) =>
  withClaude(async s => {
    const turn = s.prompt(prompt)
    await vi.waitFor(() => expect(s.status).toBe('permission'))
    await s.choose(s.model.items.at(-1)!.id, option)
    await turn
    expect(s.status).toBe('failed')
    expect(s.model.items.at(-1)).toMatchObject({ kind: 'error', message: expect.stringContaining('Chế độ quyền') })
  }))

it('nhận Claude Max và gộp dùng thêm theo khóa v1, bỏ cửa sổ đã reset', () => {
  const now = vi.spyOn(Date, 'now').mockReturnValue(1800000000000)
  const { notification, rate, sink } = hooks()
  notification('_auth/status_update', { authStatus: { kind: 'account', account: { plan: ' Claude  Max ' } } })
  expect(sink.usage).toHaveBeenLastCalledWith({ plan: 'Claude Max' })
  rate({ rateLimitType: 'five_hour', utilization: 1, resetsAt: 1800000001 })
  rate({ rateLimitType: 'overage', utilization: 0.3 })
  expect(sink.usage.mock.calls.at(-1)?.[0].windows).toMatchObject([
    { key: 'extra_usage', label: 'extra usage', usedPercent: 30 }, { key: 'five_hour' }
  ])
  now.mockReturnValue(1800000001000)
  notification('quota/status_update', { pools: [{ poolId: 'extra_usage', meters: [{ meterId: 'monthly_cap', usedPercent: 40 }] }] })
  expect(sink.usage.mock.calls.at(-1)?.[0].windows).toMatchObject([{ key: 'extra_usage', usedPercent: 40 }])
  rate({ rateLimitType: 'five_hour', utilization: 0 })
  expect(sink.usage.mock.calls.at(-1)?.[0].windows?.[1]).toMatchObject({ key: 'five_hour', usedPercent: 0, resetsAt: undefined })
})
