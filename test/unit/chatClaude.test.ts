import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { home } from './helpers'
import { checkClaude, claude, OutdatedClaude } from '../../src/chat/agents/claude'
import { Session } from '../../src/chat/session'
import type { AgentSink, LaunchSpec } from '../../src/chat/agents'
import type { TabUsage } from '../../src/chat/protocol'

const host = vi.hoisted(() => ({ l10n: { t: (s: string) => s },
  workspace: { textDocuments: [] as unknown[], getConfiguration: () => ({ get: (_: string, value: unknown) => value }) } }))
vi.mock('vscode', () => host)

afterEach(() => vi.restoreAllMocks())

function hooks() {
  const spec = claude('', '', {})
  const sink = { usage: vi.fn<AgentSink['usage']>(), header: vi.fn(), put: vi.fn(), working: vi.fn(), received: vi.fn(), login: vi.fn(), fail: vi.fn(), log: vi.fn() }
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

it('không để số đo lúc mở lại phiên thay cho số đo của lượt sau', () => {
  const { spec, sink } = hooks()
  const usage = (used: number) => spec.observe!({ type: 'update', update: { sessionUpdate: 'usage_update', used, size: 1000 } }, sink)
  const end = () => spec.observe!({ type: 'turn', result: { stopReason: 'end_turn', _meta: { quota: { token_count: { totalTokens: 250 } } } } }, sink)
  usage(100)
  spec.observe!({ type: 'prompt' }, sink)
  end()
  expect(sink.header).toHaveBeenLastCalledWith({ context: { used: 250, size: 1000 } })
  spec.observe!({ type: 'prompt' }, sink)
  usage(300)
  end()
  expect(sink.header).toHaveBeenLastCalledWith({ context: { used: 300, size: 1000 } })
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
  expect(sink.put).not.toHaveBeenCalled()
})

it('dừng nếu nguồn API key ghi đè đăng nhập bằng gói Claude', () => {
  const { sink, notification } = hooks()
  notification('_auth/status_update', { authStatus: { kind: 'api_key', detail: 'private', account: { plan: 'pro' } } })
  expect(sink.login).not.toHaveBeenCalled()
  expect(sink.fail).toHaveBeenCalledWith(expect.stringContaining('API key'))
  expect(sink.usage).not.toHaveBeenCalled()
  expect(JSON.stringify(sink.put.mock.calls)).not.toContain('private')
})

async function withClaude(run: (s: Session, reports: TabUsage[], trace: string[]) => Promise<void>, load?: string,
  env: LaunchSpec['env'] = {}, team?: ConstructorParameters<typeof Session>[5]) {
  const reports: TabUsage[] = [], trace: string[] = []
  const session = new Session(home, vi.fn(), line => trace.push(line), value => reports.push(value), undefined, team)
  const agent = claude('', '', {})
  session.start(Promise.resolve({ ...agent, args: [resolve('test/fakes/acpAgent.mjs')], env }), load)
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
    expect(s.header.modes?.map(o => o.id)).toEqual(['default', 'auto', 'plan'])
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

it('hiện bản tóm tắt khi nén hội thoại thành một bước, không phải tin nhắn của người dùng', async () => {
  await withClaude(async s => {
    expect(s.model.items.at(-1)).toMatchObject({ kind: 'tool', title: 'Compact conversation', status: 'completed', output: 'Earlier work' })
    expect(JSON.stringify(s.model.items)).not.toContain('being continued')
  }, 'fake-1', { FAKE_COMPACTED: '1' })
  const { spec } = hooks()
  const step = (status: string, error?: string) => spec.mapUpdate!({ sessionUpdate: 'compaction_update', compactionId: 'a', status, error })
  expect(step('in_progress')).toMatchObject({ toolCallId: 'a', status: 'in_progress' })
  expect(step('cancelled')).toMatchObject({ status: 'failed' })
  expect(step('failed', 'Too long')).toMatchObject({ status: 'failed', content: [{ content: { text: 'Too long' } }] })
})

it.each(['acceptEdits', 'default'])('giữ cùng phiên và về Hỏi trước khi model mới báo fallback %s', fallback =>
  withClaude(async (s, _reports, trace) => {
    const id = s.sessionId
    await s.configure({ mode: 'auto' }, async () => true)
    await s.prompt('claude-main')
    expect(s.header.mode).toBe('auto')
    await s.configure({ id: 'model', value: 'compatible' })
    expect(s.header).toMatchObject({ mode: 'auto', model: 'compatible' })
    await s.configure({ id: 'model', value: 'large' })
    expect(s.header).toMatchObject({ mode: 'default', model: 'large' })
    expect(s.sessionId).toBe(id)
    expect(s.model.items.at(-1)).toMatchObject({ kind: 'notice', text: expect.stringContaining('Switched to Manual') })
    expect(JSON.stringify(s.model.items)).not.toMatch(/Auto mode unavailable|using Accept edits instead/)
    if (fallback === 'acceptEdits') expect(s.model.items).toContainEqual(expect.objectContaining({
      kind: 'notice', text: 'Model settings refreshed'
    }))
    expect(trace.filter(t => t === '→ session/set_mode')).toHaveLength(3)
    await s.prompt('claude-main')
    expect(s.model.items.filter(i => i.kind === 'user')).toHaveLength(2)
    expect(s.model.items.filter(i => i.kind === 'assistant').map(i => i.markdown)).toEqual(['blue boat', 'blue boat'])
    expect(s.status).toBe('idle')
  }, undefined, { FAKE_SETTINGS: 'claude', FAKE_AUTO_FALLBACK: fallback }))

it('vẫn dừng khi thay mode ngoài lượt đổi model', () => withClaude(async s => {
  await s.configure({ mode: 'auto' }, async () => true)
  await s.prompt('claude-auto-outside-switch')
  expect(s.status).toBe('failed')
  expect(s.model.items.at(-1)).toMatchObject({ kind: 'error', message: expect.stringContaining('permission mode') })
}, undefined, { FAKE_SETTINGS: 'claude' }))

it('không nới cửa kiểm mode với thông báo lạ trong lúc đổi model', () => withClaude(async s => {
  await s.configure({ mode: 'auto' }, async () => true)
  await s.configure({ id: 'model', value: 'large' })
  expect(s.status).toBe('failed')
  expect(s.model.items.at(-1)).toMatchObject({ kind: 'error', message: expect.stringContaining('permission mode') })
}, undefined, { FAKE_SETTINGS: 'claude', FAKE_AUTO_FALLBACK: 'plan' }))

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
    expect(s.model.items.at(-1)).toMatchObject({ kind: 'error', message: expect.stringContaining('another account') })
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
    // A plan names the mode that follows. Skipping all permissions is never an option.
    expect(item.options.map(o => o.optionId)).toEqual(prompt === 'claude-exit' ? ['exit-plan-auto', 'exit-plan-accept-edits', choice, 'reject'] : [choice, 'reject'])
    await s.choose(item.id, item.options.findIndex(o => o.optionId === choice))
    await turn
    expect(s.model.items[Number(item.id)]).toMatchObject({ resolved: choice })
    expect(s.header.mode).toBe(target)
    expect(s.status).toBe('idle')
  }
}))

it('shows a plan, continues in the chosen mode, and sends the feedback after the refused turn has ended', () => withClaude(async s => {
  const open = async () => {
    const turn = s.prompt('claude-plan')
    await vi.waitFor(() => expect(s.status).toBe('permission'))
    const item = s.model.items.at(-1)!
    if (item.kind !== 'permission') throw Error()
    return { turn, item }
  }
  const first = await open()
  expect(first.item).toMatchObject({ plan: 'Gift card support', toolKind: 'switch_mode' })
  expect(s.model.plans.get(Number(first.item.id))).toContain('never below zero')
  expect(await s.redirect(first.item.id, 'Keep the leftover balance')).toBe(true)
  await first.turn
  await vi.waitFor(() => expect(s.status).toBe('idle'))
  expect(s.model.items[Number(first.item.id)]).toMatchObject({ resolved: 'reject' })
  expect(s.model.items.filter(i => i.kind === 'user').at(-1)).toMatchObject({ text: 'Keep the leftover balance' })
  const second = await open()
  const confirm = vi.fn(async () => false)
  await s.choose(second.item.id, 0, confirm)
  await second.turn
  // The answer already says Auto, so no second question follows.
  expect(confirm).not.toHaveBeenCalled()
  expect(s.header.mode).toBe('auto')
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
    expect(s.model.items.at(-1)).toMatchObject({ kind: 'error', message: expect.stringContaining('permission mode') })
  }))

it('follows turns that Claude Code starts, also while its state stays running', () => {
  const { notification, sink } = hooks()
  const message = (value: object) => notification('_claude/sdkMessage', { sessionId: 'x', message: value })
  message({ type: 'system', subtype: 'init' })
  expect(sink.working).not.toHaveBeenCalled()
  message({ type: 'system', subtype: 'session_state_changed', state: 'running' })
  message({ type: 'result', num_turns: 0 })
  expect(sink.working.mock.calls).toEqual([[true]])
  sink.working.mockClear()
  message({ type: 'result', num_turns: 2 })
  message({ type: 'system', subtype: 'init' })
  message({ type: 'result', num_turns: 0, is_error: true })
  message({ type: 'system', subtype: 'session_state_changed', state: 'idle' })
  expect(sink.working.mock.calls).toEqual([[false, false], [true], [false, true], [false]])
})

it('drops the queued prompt when a turn that Claude Code started fails', () => withClaude(async s => {
  await s.prompt('own-turn-fail')
  await vi.waitFor(() => expect(s.status).toBe('running'))
  s.enqueue('ui-header')
  await vi.waitFor(() => expect(s.status).toBe('idle'), { timeout: 3000 })
  expect(s.model.items.at(-1)).toMatchObject({ kind: 'notice', text: 'Queued request canceled.' })
}))

it('lists live background commands without subagents and ambient tasks', () => {
  vi.spyOn(Date, 'now').mockReturnValue(5000)
  const { spec, notification, sink } = hooks()
  const tasks = (...value: object[]) => notification('_claude/sdkMessage', { message: { type: 'system', subtype: 'background_tasks_changed', tasks: value } })
  const review = { task_id: 'a', task_type: 'local_bash', description: 'Run Codex review' }
  tasks({ ...review, start_time: 1000 }, { task_id: 'b', task_type: 'local_agent', description: 'agent' },
    { task_id: 'c', task_type: 'monitor', description: 'watch', ambient: true })
  expect(sink.header).toHaveBeenLastCalledWith({ background: [{ id: 'a', name: 'Run Codex review', startedAt: 1000 }] })
  // An entry without a start time keeps the one that is already known.
  tasks(review, { task_id: 'd', task_type: 'local_bash', description: 'Build' })
  expect(sink.header).toHaveBeenLastCalledWith({ background: [
    { id: 'a', name: 'Run Codex review', startedAt: 1000 }, { id: 'd', name: 'Build', startedAt: 5000 }] })
  const update = (value: object) => spec.observe!({ type: 'update', update: { sessionUpdate: 'tool_call_update', toolCallId: 'x', ...value } }, sink)
  update({ rawInput: { command: 'codex exec "review"', run_in_background: true } })
  update({ _meta: { claudeCode: { toolResponse: { backgroundTaskId: 'a', backgroundOutputPath: '/tmp/tasks/a.output' } } } })
  update({ status: 'completed' })
  expect(spec.tasks!().map(({ id, state }) => [id, state])).toEqual([['a', 'running'], ['b', 'completed'], ['d', 'running']])
  expect(spec.tasks!()[0]).toMatchObject({ command: 'codex exec "review"', output: '/tmp/tasks/a.output' })
  tasks()
  expect(sink.header).toHaveBeenLastCalledWith({ background: [] })
  expect(spec.tasks!().every(task => task.state === 'completed' && task.endedAt === 5000)).toBe(true)
})

it('knows an agent CLI that a script starts, also when the command writes the script', () => {
  const { spec, sink, notification } = hooks()
  const update = (toolCallId: string, value: object) => spec.observe!({ type: 'update', update: { sessionUpdate: 'tool_call_update', toolCallId, ...value } }, sink)
  spec.observe!({ type: 'open', result: {}, cwd: home }, sink)
  notification('_claude/sdkMessage', { message: { type: 'system', subtype: 'background_tasks_changed', tasks: [{ task_id: 'a', task_type: 'local_bash', description: 'Codex 1' }] } })
  update('x', { rawInput: { command: 'bash started.sh', run_in_background: true } })
  expect(spec.tasks!()).toHaveLength(1)
  writeFileSync(join(home, 'started.sh'), 'codex exec "$1"\n')
  update('x', { _meta: { claudeCode: { toolResponse: { backgroundTaskId: 'a' } } } })
  expect(spec.tasks!()).toMatchObject([{ id: 'a', command: 'bash started.sh', full: expect.stringContaining('codex exec') }])
  // A command inside the turn shows up while it runs.
  update('y', { rawInput: { command: 'bash started.sh hi', description: 'Ask Codex' } })
  expect(spec.tasks!()[1]).toMatchObject({ id: 'y', name: 'Ask Codex', inTurn: true, full: expect.stringContaining('codex exec "hi"') })
})

it('tells which tools can write files and which commands go on in the background', () => {
  const { spec } = hooks()
  const update = (claudeCode: object) => ({ sessionUpdate: 'tool_call_update' as const, toolCallId: 'x', _meta: { claudeCode } })
  expect(['mcp__files__write', 'NotebookEdit', 'mcp__agent_accounts__read_task', 'TodoWrite', undefined].map(toolName => spec.mayWrite!(update({ toolName }))))
    .toEqual([true, true, false, false, false])
  expect(spec.backgroundTask!(update({ toolResponse: { backgroundTaskId: 'a' } }))).toBe('a')
  expect(spec.backgroundTask!(update({ toolResponse: 'text' }))).toBeUndefined()
  expect(spec.backgroundTask!({ sessionUpdate: 'tool_call_update', toolCallId: 'x' })).toBeUndefined()
})

it('follows a subagent and an agent CLI inside the turn, with the state that the CLI reports', () => {
  const { spec, notification, sink } = hooks()
  const system = (subtype: string, value: object) => notification('_claude/sdkMessage', { message: { type: 'system', subtype, ...value } })
  const update = (toolCallId: string, value: object) => spec.observe!({ type: 'update', update: { sessionUpdate: 'tool_call_update', toolCallId, ...value } }, sink)
  // Message order recorded from Claude Code 2.1.354.
  system('background_tasks_changed', { tasks: [{ task_id: 'abe2', task_type: 'local_agent', subagent_type: 'general-purpose', description: 'Review auth', start_time: 7 }] })
  system('task_started', { task_id: 'abe2', task_type: 'local_agent', description: 'Review auth', subagent_type: 'general-purpose', prompt: 'Review it' })
  update('t1', { _meta: { claudeCode: { toolResponse: { agentId: 'abe2', resolvedModel: 'claude-sonnet-5-6' } } } })
  system('task_progress', { task_id: 'abe2', usage: { total_tokens: 13 } })
  expect(spec.tasks!()).toEqual([expect.objectContaining({ id: 'abe2', kind: 'agent', type: 'general-purpose', model: 'claude-sonnet-5-6', prompt: 'Review it', tokens: 13, startedAt: 7, state: 'running' })])
  // A foreground subagent is never in the list of background tasks.
  system('task_started', { task_id: 'fore', task_type: 'local_agent', description: 'Look up' })
  system('background_tasks_changed', { tasks: [] })
  expect(spec.tasks!().map(task => task.state)).toEqual(['completed', 'running'])
  system('task_notification', { task_id: 'fore', status: 'stopped' })
  expect(spec.tasks!()[1].state).toBe('stopped')
  update('t2', { rawInput: { command: 'ls' } })
  update('t3', { rawInput: { command: 'codex exec "check"', description: 'Ask Codex' } })
  expect(spec.tasks!()[2]).toMatchObject({ id: 't3', name: 'Ask Codex', inTurn: true, state: 'running' })
  update('t3', { status: 'failed' })
  expect(spec.tasks!()).toHaveLength(3)
  expect(spec.tasks!()[2].state).toBe('failed')
})

it('stays busy during a turn that Claude Code starts, then sends the queued prompt', () => withClaude(async s => {
  await s.prompt('own-turn')
  expect(s.status).toBe('idle')
  await vi.waitFor(() => expect(s.status).toBe('running'))
  await vi.waitFor(() => expect(s.model.items.at(-1)).toMatchObject({ kind: 'tool', status: 'in_progress' }))
  await s.prompt('refused while running')
  s.enqueue('ui-header')
  await vi.waitFor(() => expect(s.header.context?.used).toBe(25), { timeout: 3000 })
  await vi.waitFor(() => expect(s.status).toBe('idle'))
  expect(s.model.items.flatMap(i => i.kind === 'user' ? [i.text] : [])).toEqual(['own-turn', 'ui-header'])
}))

it('stops a turn that Claude Code started and drops the queued prompt', () => withClaude(async s => {
  await s.prompt('own-turn-stop')
  await vi.waitFor(() => expect(s.status).toBe('running'))
  s.enqueue('ui-header')
  await s.cancel()
  expect(s.status).toBe('stopping')
  await vi.waitFor(() => expect(s.status).toBe('idle'))
  expect(s.hasQueuedPrompt).toBe(false)
  expect(s.model.items.at(-1)).toMatchObject({ kind: 'notice', text: 'Queued request canceled.' })
}))

it('suggests the next message only in a main session, until the user sends one', async () => {
  const suggestion = 'Commit the change and open a pull request'
  await withClaude(async s => {
    await s.prompt('claude-suggest')
    await vi.waitFor(() => expect(s.header.suggestion).toBe(suggestion))
    const turn = s.prompt('ui-header')
    expect(s.header.suggestion).toBeUndefined()
    await turn
    expect(s.header.suggestion).toBeUndefined()
  }, undefined, {}, { agents: () => [], propose: () => ({ error: '' }), read: () => ({ error: '' }) } as never)
  await withClaude(async s => {
    await s.prompt('claude-suggest')
    await new Promise(done => setTimeout(done, 200))
    expect(s.header.suggestion).toBeUndefined()
  })
})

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

it('trả lời hook của adapter về file chưa lưu', async () => {
  host.workspace.textDocuments = [{ isDirty: true, uri: { scheme: 'file', fsPath: resolve(home, 'a.ts') }, save: async () => false }]
  await withClaude(async s => {
    await s.prompt('file-tool')
    expect(s.model.items.at(-1)).toMatchObject({ kind: 'assistant', markdown: expect.stringContaining('unsaved changes to a.ts') })
  })
})
