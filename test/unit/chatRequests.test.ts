import type { CreateElicitationRequest } from '@agentclientprotocol/sdk/unstable'
import { resolve } from 'node:path'
import { expect, it, vi } from 'vitest'
import type { Memento } from 'vscode'
import { claude } from '../../src/chat/agents/claude'
import { Bookmarks } from '../../src/chat/bookmarks'
import { Conversation, type Job, type Segment } from '../../src/chat/conversation'
import { FollowUps } from '../../src/chat/followUps'
import { Limits } from '../../src/chat/limits'
import { validate } from '../../src/chat/protocol'
import { formContent, readForm } from '../../src/chat/questions'
import { Transcript } from '../../src/chat/model'
import { answer } from '../../src/chat/results'
import { project } from '../../src/chat/patch'
import { Session, type Draft } from '../../src/chat/session'
import type { UsageSnapshot, UsageWindow } from '../../src/core/types'
import { ChatState } from '../../webview/chat/state'
import { account, home } from './helpers'

vi.mock('vscode', () => ({ l10n: { t: (s: string, ...args: unknown[]) => s.replace(/\{(\d)\}/g, (_, i) => String(args[i])) } }))

async function open(run: (s: Session, drafts: Draft[]) => Promise<void>, env = {}) {
  const session = new Session(home, vi.fn(), vi.fn())
  const drafts: Draft[] = []
  session.onDraft = draft => drafts.push(draft)
  session.start(Promise.resolve({ ...claude('', '', {}), args: [resolve('test/fakes/acpAgent.mjs')], env }))
  try {
    await vi.waitFor(() => expect(session.status).toBe('idle'), { timeout: 5000 })
    await run(session, drafts)
  } finally { await session.dispose() }
}
const users = (s: Session) => s.model.items.flatMap(i => i.kind === 'user' ? [i.text] : [])
const markdown = (s: Session) => s.model.items.flatMap(i => i.kind === 'assistant' ? [i.markdown] : []).join('\n')
const status = (s: Session, value: Session['status']) => vi.waitFor(() => expect(s.status).toBe(value), { timeout: 4000 })

it('asks the question of an agent and sends the answers in its own terms', () => open(async s => {
  const turn = s.prompt('ui-question')
  await status(s, 'permission')
  const item = s.model.items.at(-1)!
  expect(item).toMatchObject({ kind: 'question', external: false, fields: [
    { type: 'one', title: 'Scope', options: [{ label: 'Only src' }, { label: 'Everything' }] }, { type: 'text', title: 'Other' }, { type: 'many' }] })
  // Refused answers leave the card open.
  s.answer(item.id, [5, null, null])
  s.answer(item.id, [0])
  s.answer('99', [0, null, null])
  expect(s.status).toBe('permission')
  s.answer(item.id, [0, ' keep the API ', [2, 0]])
  await turn
  expect(markdown(s)).toContain(JSON.stringify({ action: 'accept', content: { question_0: 'src', question_0_custom: 'keep the API', question_1: ['unit', 'lint'] } }))
  expect(s.model.items[Number(item.id)]).toMatchObject({ state: 'answered', answers: ['Only src', 'keep the API', 'Unit tests, Lint'] })
  const second = s.prompt('ui-question')
  await status(s, 'permission')
  s.answer(s.model.items.at(-1)!.id)
  await second
  expect(markdown(s)).toContain('Answer: {"action":"decline"}')
}))

it('refuses forms that it cannot show faithfully, above all secrets', () => {
  const form = (properties: object, required: string[] = []) => readForm({ mode: 'form', sessionId: 's', message: 'M',
    requestedSchema: { type: 'object', properties, required } } as CreateElicitationRequest)
  expect(form({ key: { type: 'string', _meta: { codex: { isSecret: true } } } })).toBeUndefined()
  expect(form({ a: { type: 'object' } })).toBeUndefined()
  expect(form({ a: { type: 'array', items: { type: 'string' } } })).toBeUndefined()
  expect(readForm({ mode: 'url', sessionId: 's', message: 'M', url: 'https://example.test', elicitationId: '1' })).toBeUndefined()
  const { fields } = form({ n: { type: 'integer', title: 'Count' }, ok: { type: 'boolean' }, e: { type: 'string', enum: ['a', 'b'] } }, ['n'])!
  expect(formContent(fields, ['2.5', null, null])).toBeUndefined()
  expect(fields.map(f => [f.key, f.type, f.required])).toEqual([['n', 'number', true], ['ok', 'boolean', undefined], ['e', 'one', undefined]])
  expect(formContent(fields, ['3', false, 1])?.content).toEqual({ n: 3, ok: false, e: 'b' })
  for (const answers of [[null, true, 0], ['x', null, null], ['3', 'yes', null]]) expect(formContent(fields, answers)).toBeUndefined()
  const tab = crypto.randomUUID()
  expect(validate({ type: 'answer', tab, id: '3', answers: [0, null, 'x', [1], true] })).toBe(true)
  expect(validate({ type: 'answer', tab, id: '3' })).toBe(true)
  for (const answers of ['x', [{}], [-1], [[1.5]], ['x'.repeat(8001)]]) expect(validate({ type: 'answer', tab, id: '3', answers })).toBe(false)
})

it('sends a message into the running turn, and lets it wait when that is not possible', () => open(async s => {
  const turn = s.prompt('wait-steer')
  await status(s, 'running')
  expect(s.header.steer).toBe(true)
  expect(await s.interject('refuse-steer', undefined, { text: 'refuse-steer' })).toBe(true)
  expect(s.queued.map(m => m.text)).toEqual(['refuse-steer'])
  await s.unqueue(s.queued[0].id)
  expect(s.hasQueuedPrompt).toBe(false)
  expect(await s.interject('Only src')).toBe(true)
  await turn
  expect(users(s)).toEqual(['wait-steer', 'Only src'])
  expect(markdown(s)).toContain('Steered: Only src')
  expect(s.status).toBe('idle')
  expect(s.header.steer).toBe(false)
}, { FAKE_SETTINGS: 'claude' }))

it('returns the queued message when the turn is stopped or fails, and sends it after a normal end', () => open(async (s, drafts) => {
  const draft = { text: 'later', attachments: [{ type: 'file' as const, path: 'a.ts' }] }
  void s.prompt('wait')
  await status(s, 'running')
  expect(s.enqueue('later', undefined, draft)).toBe(true)
  await s.cancel()
  await status(s, 'idle')
  expect(drafts).toEqual([draft])
  expect(s.model.items.at(-1)).toMatchObject({ kind: 'notice', text: expect.stringContaining('back in the input box') })
  expect(users(s)).toEqual(['wait'])
  const failing = s.prompt('error')
  s.enqueue('next', undefined, { text: 'next' })
  await failing
  expect(drafts.at(-1)).toEqual({ text: 'next' })
  const turn = s.prompt('ui-header')
  s.enqueue('ui-header', undefined, { text: 'ui-header' })
  await turn
  expect(drafts).toHaveLength(2)
  expect(users(s).slice(-2)).toEqual(['ui-header', 'ui-header'])
}))

it('sends many waiting messages one after the other, and gives all of them back in order after a stop', () => open(async (s, drafts) => {
  const add = (...texts: string[]) => texts.map(text => s.enqueue(text, undefined, { text }))
  void s.prompt('ui-header')
  await status(s, 'running')
  expect(add('ui-header', 'skip', 'wait', 'a', 'b')).toEqual([true, true, true, true, true])
  await s.unqueue(s.queued[1].id)
  await s.unqueue('unknown')
  expect(drafts.splice(0)).toEqual([{ text: 'skip' }])
  await vi.waitFor(() => expect(users(s)).toEqual(['ui-header', 'ui-header', 'wait']))
  expect(s.queued.map(m => m.text)).toEqual(['a', 'b'])
  await s.cancel()
  await status(s, 'idle')
  // Each one goes in front of the last, so the first message ends on top.
  expect(drafts).toEqual([{ text: 'b' }, { text: 'a' }])
  expect(users(s)).toHaveLength(3)
  void s.prompt('wait')
  await status(s, 'running')
  expect(add(...Array.from({ length: 21 }, String)).filter(Boolean)).toHaveLength(20)
  await s.cancel()
}))

it('shows the permission of a turn that the CLI started, and of work in the background', () => open(async s => {
  await s.prompt('own-turn-permission')
  await status(s, 'permission')
  await s.choose(s.model.items.at(-1)!.id, 0)
  await vi.waitFor(() => expect(markdown(s)).toContain('Outcome: selected'))
  await status(s, 'idle')
  // The turn ends while a background subagent still waits. Its card stays, and the next message waits for it.
  const turn = s.prompt('background-permission')
  await status(s, 'permission')
  const { id } = s.model.items.at(-1)!
  await turn
  expect(s.status).toBe('permission')
  expect(s.model.items[Number(id)]).not.toHaveProperty('resolved')
  await s.choose(id, 2)
  await status(s, 'idle')
  await vi.waitFor(() => expect(markdown(s)).toContain('Late outcome: selected'))
}))

it('gives a waiting message back when the user stops, whatever the session waits for', () => open(async (s, drafts) => {
  // A card of background work outlives its turn, and Stop must not send the queued message.
  const turn = s.prompt('background-permission')
  await status(s, 'permission')
  s.enqueue('later', undefined, { text: 'later' })
  await turn
  expect(s.queued.map(m => m.text)).toEqual(['later'])
  await s.cancel()
  await status(s, 'idle')
  expect(drafts).toEqual([{ text: 'later' }])
  // The adapter refuses the message only after the user has stopped the turn.
  void s.prompt('wait')
  await status(s, 'running')
  const sent = s.interject('slow-refuse')
  await s.cancel()
  expect(await sent).toBe(false)
  expect(s.turnFailed).toBe(true)
  expect(users(s)).toEqual(['background-permission', 'wait'])
}, { FAKE_SETTINGS: 'claude' }))

it('is ready again after the CLI process of a turn died', () => open(async s => {
  await s.prompt('crash-in-turn')
  expect(s.status).toBe('idle')
  expect(s.turnFailed).toBe(true)
  expect(s.mayWrite).toBe(false)
  await s.prompt('ui-header')
  expect(s.turnFailed).toBe(false)
}))

it('gives the waiting message back when the CLI stops during its own turn', () => open(async (s, drafts) => {
  await s.prompt('own-turn-crash')
  await status(s, 'running')
  s.enqueue('later', undefined, { text: 'later' })
  await status(s, 'failed')
  expect(drafts).toEqual([{ text: 'later' }])
  expect(s.hasQueuedPrompt).toBe(false)
}))

const window = (key: string, usedPercent: number, resetsAt?: number): UsageWindow => ({ key, label: key, usedPercent, resetsAt, windowMinutes: key === 'five_hour' ? 300 : 10080 })
const snapshot = (windows: UsageWindow[], fetchedAt = 0): UsageSnapshot => ({ accountId: 'a', status: 'ok', windows, fetchedAt })

it('ends a limit when the full windows of the account have reset', () => {
  let usage: UsageSnapshot | undefined
  const limits = new Limits(() => usage)
  const minute = 60_000
  expect(limits.limited('a', 0)).toBeUndefined()
  limits.mark('a', 0)
  // Without a reset time, the account is tried again after half an hour.
  expect(limits.limited('a', 29 * minute)).toEqual({ until: undefined })
  expect(limits.limited('a', 31 * minute)).toBeUndefined()
  limits.mark('a', 0)
  usage = snapshot([window('five_hour', 100, 60 * minute), window('seven_day', 80, 900 * minute), window('seven_day_opus', 100, 800 * minute)])
  expect(limits.limited('a', minute)).toEqual({ until: 60 * minute })
  expect(limits.room('a', minute)).toEqual({ left: 0, freeAt: 60 * minute })
  // The host drops windows that have reset, but the mark remembers the time.
  usage = snapshot([window('seven_day', 80, 900 * minute)])
  expect(limits.limited('a', 59 * minute)).toEqual({ until: 60 * minute })
  expect(limits.limited('a', 60 * minute)).toBeUndefined()
  expect(limits.room('a', 60 * minute)).toEqual({ left: 20 })
  expect(limits.near('a', minute)).toBeUndefined()
  usage = snapshot([window('five_hour', 92.6, 60 * minute)])
  expect(limits.near('a', minute)).toEqual({ minutes: 300, used: 92, resetsAt: 60 * minute })
  expect(limits.near('a', 31 * minute)).toBeUndefined()
  usage = snapshot([window('five_hour', 100, 60 * minute)])
  limits.mark('a', 0)
  limits.clear('a', minute, minute)
  expect(limits.limited('a', minute)).toBeDefined()
})

function followUps(limits = new Limits(() => undefined)) {
  const send = vi.fn<(text: string) => boolean>(() => true)
  const c = new Conversation('c', home)
  const part = { id: 'main', account: account(), session: { send } } as unknown as Segment
  c.segments.push(part)
  c.report = true
  const task = (id: string, live = false) => {
    const job = { id, title: 'Task ' + id, parent: 'main', live, account: account('b', 'codex'), endedAt: Date.now(), outcome: live ? undefined : 'completed',
      session: { status: live ? 'running' : 'idle', header: { model: 'm' }, model: { items: [{ kind: 'tool' }, { kind: 'assistant', markdown: 'Answer ' + id + ' token: abc' }] } } } as unknown as Job
    c.jobs.push(job)
    return job
  }
  const state = { free: true, valid: true }
  const stalled = vi.fn()
  const follow = new FollowUps({ valid: () => state.valid, free: () => state.free, changed: vi.fn(), stalled }, limits)
  return { c, send, task, follow, state, part, stalled }
}

it('brings finished tasks back in one message, and stops after five turns without the user', () => {
  vi.useFakeTimers()
  try {
    const { c, send, task, follow, state, stalled } = followUps()
    const slow = task('slow', true)
    follow.finished(c, task('1'))
    follow.finished(c, task('2'))
    vi.advanceTimersByTime(30_000)
    expect(send).not.toHaveBeenCalled()
    Object.assign(slow, { live: false, outcome: 'failed', endedAt: Date.now() })
    state.free = false
    follow.finished(c, slow)
    vi.advanceTimersByTime(10_000)
    expect(send).not.toHaveBeenCalled()
    state.free = true
    follow.deliver(c)
    vi.advanceTimersByTime(3000)
    expect(send).toHaveBeenCalledOnce()
    const [text] = send.mock.calls[0]
    expect(text.match(/BEGIN TASK/g)).toHaveLength(3)
    expect(text).toContain('Answer 1')
    expect(text).toContain('Outcome: failed')
    expect(text).not.toContain('abc')
    // The user did not write it, so the chat shows only which tasks ended.
    expect(project({ kind: 'user', id: '3', text, attachments: [], fork: true }, home)).toEqual({ kind: 'user', id: '3', text: '', attachments: [],
      tasks: ['1', '2', 'slow'].map(id => ({ title: 'Task ' + id, agent: 'Codex · label · m', done: id !== 'slow' })) })
    for (let i = 0; i < 6; i++) { follow.finished(c, task('x' + i)); vi.advanceTimersByTime(3000) }
    expect(send).toHaveBeenCalledTimes(5)
    expect(stalled).toHaveBeenCalled()
    follow.reset(c)
    follow.deliver(c)
    vi.advanceTimersByTime(3000)
    expect(send).toHaveBeenCalledTimes(6)
    // Tasks of an earlier account, or without permission, stay with the user.
    Object.assign(task('old'), { parent: 'before' })
    follow.finished(c, c.jobs.at(-1)!)
    c.report = false
    follow.finished(c, task('off'))
    vi.advanceTimersByTime(3000)
    expect(send).toHaveBeenCalledTimes(6)
  } finally { vi.useRealTimers() }
})

it('keeps results while the account is limited or after the user stopped the turn', () => {
  vi.useFakeTimers({ now: 0 })
  try {
    const limits = new Limits(() => undefined)
    const { c, send, task, follow, part, stalled } = followUps(limits)
    limits.mark('a')
    follow.finished(c, task('1'))
    vi.advanceTimersByTime(5000)
    expect(c.results).toHaveLength(1)
    // A turn that began before the refusal proves nothing.
    limits.clear('a', -1)
    expect(limits.limited('a')).toBeDefined()
    limits.clear('a', 1)
    part.session.turnFailed = true
    follow.deliver(c)
    vi.advanceTimersByTime(5000)
    expect(stalled).toHaveBeenCalledOnce()
    expect(send).not.toHaveBeenCalled()
    part.session.turnFailed = false
    follow.deliver(c)
    // The main agent read this one itself.
    follow.finished(c, Object.assign(task('read'), { read: true }))
    vi.advanceTimersByTime(5000)
    expect(send).toHaveBeenCalledOnce()
    expect(send.mock.calls[0][0].match(/BEGIN TASK/g)).toHaveLength(1)
    expect(c.warning).toBeUndefined()
    // The limit stopped that turn, so the result waits. After the reset the user decides how to go on.
    limits.mark('a')
    part.session.turnFailed = true
    follow.ended(c, true)
    expect(c.results).toHaveLength(1)
    vi.advanceTimersByTime(20 * 60_000)
    expect(stalled).toHaveBeenCalledOnce()
    vi.advanceTimersByTime(12 * 60_000)
    expect(stalled).toHaveBeenCalledTimes(2)
    expect(send).toHaveBeenCalledOnce()
    part.session.turnFailed = false
    follow.ended(c, false)
    vi.advanceTimersByTime(3000)
    expect(send).toHaveBeenCalledTimes(2)
    follow.ended(c, false)
    expect(c.results).toHaveLength(0)
  } finally { vi.useRealTimers() }
})

it('continues once after the reset, unless the user takes over', () => {
  vi.useFakeTimers({ now: 0 })
  try {
    let usage = snapshot([window('five_hour', 100, 3_600_000)])
    const limits = new Limits(() => usage)
    const { c, send, follow, state } = followUps(limits)
    follow.schedule(c, true)
    expect(c.resume).toBeUndefined()
    limits.mark('a')
    follow.schedule(c, true)
    expect(c.resume?.at).toBe(3_660_000)
    follow.schedule(c, false)
    follow.schedule(c, true)
    follow.reset(c)
    vi.advanceTimersByTime(4_000_000)
    expect(send).not.toHaveBeenCalled()
    usage = snapshot([window('five_hour', 100, 8_000_000)])
    limits.mark('a')
    follow.schedule(c, true)
    // The service moved the reset, so the chat waits again.
    vi.advanceTimersByTime(4_000_000)
    usage = snapshot([window('five_hour', 100, 9_000_000)])
    vi.advanceTimersByTime(100_000)
    expect(send).not.toHaveBeenCalled()
    // Another conversation edits files at that moment.
    state.free = false
    vi.advanceTimersByTime(1_000_000)
    expect(c.resume).toBeDefined()
    expect(send).not.toHaveBeenCalled()
    state.free = true
    vi.advanceTimersByTime(30_000)
    expect(send).toHaveBeenCalledOnce()
    expect(c.resume).toBeUndefined()
    // The folder of the conversation was closed.
    usage = snapshot([window('five_hour', 100, Date.now() + 1000)])
    limits.mark('a')
    follow.schedule(c, true)
    state.valid = state.free = false
    vi.advanceTimersByTime(100_000)
    expect(c.resume).toBeUndefined()
  } finally { vi.useRealTimers() }
})

it('puts a returned message before the draft, and behind text that is being sent', () => {
  const state = new ChatState()
  const tab = { id: 't', route: 'r', label: 'T', status: 'running' as const, readOnly: false, canResume: false, queued: false, header: { account: 'A', provider: 'claude' as const } }
  state.receive({ type: 'patch', tabs: [tab], active: 't', patches: [] })
  const session = state.sessions.get('t')!
  session.text = 'typing'
  session.attachments = [{ type: 'file', path: 'b.ts' }]
  state.receive({ type: 'draft', tab: 't', text: 'first', attachments: [{ type: 'file', path: 'a.ts' }] })
  expect(session).toMatchObject({ text: 'first\ntyping', attachments: [{ path: 'a.ts' }, { path: 'b.ts' }] })
  session.pending = { length: session.text.length, attachments: 2 }
  state.receive({ type: 'draft', tab: 't', text: 'kept', attachments: [{ type: 'file', path: 'c.ts' }] })
  state.receive({ type: 'submitted', tab: 'r', accepted: true })
  expect(session).toMatchObject({ text: 'kept', attachments: [{ path: 'c.ts' }], pending: undefined })
})

it('changes model, effort and mode during a turn, and keeps the old setting when the CLI refuses', () => open(async s => {
  const turn = s.prompt('wait-steer')
  await status(s, 'running')
  const effort = s.header.effort!
  await s.configure({ id: effort.id, value: 'high' })
  expect(s.header.effort?.current).toBe('high')
  await s.configure({ id: effort.id, value: 'medium' })
  expect(s.header.effort?.current).toBe('high')
  expect(s.model.items.at(-1)).toMatchObject({ kind: 'notice', text: expect.stringContaining('unchanged') })
  await s.configure({ mode: 'auto' }, async () => false)
  expect(s.header.mode).toBe('default')
  await s.configure({ mode: 'auto' }, async () => true)
  expect(s.header.mode).toBe('auto')
  // The new model has no Auto mode. It must not end in Accept Edits, which nobody chose.
  await s.configure({ id: 'model', value: 'large' })
  expect(s.header).toMatchObject({ model: 'large', mode: 'default' })
  expect(s.status).toBe('running')
  await s.interject('go on')
  await turn
  expect(s.status).toBe('idle')
  await s.prompt('hello')
  expect(s.status).toBe('idle')
}, { FAKE_SETTINGS: 'claude' }))

it('applies two quick settings at the end of a turn and still sends the queued message', () => open(async (s, drafts) => {
  const turn = s.prompt('wait-steer')
  await status(s, 'running')
  s.enqueue('hello', undefined, { text: 'hello' })
  const changes = [s.configure({ id: s.header.effort!.id, value: 'high' }), s.configure({ mode: 'plan' })]
  await s.interject('go on')
  await Promise.all([turn, ...changes])
  await status(s, 'idle')
  expect(s.header).toMatchObject({ mode: 'plan', effort: { current: 'high' } })
  expect([users(s), drafts]).toEqual([['wait-steer', 'go on', 'hello'], []])
}, { FAKE_SETTINGS: 'claude' }))

it('finishes a setting that is still changing when the turn ends before the next turn starts', () => open(async s => {
  const turn = s.prompt('wait-steer')
  await status(s, 'running')
  s.enqueue('hello')
  const change = s.configure({ mode: 'plan' })
  await s.interject('go on')
  await Promise.all([turn, change])
  await status(s, 'idle')
  expect(s.header.mode).toBe('plan')
  expect(users(s)).toEqual(['wait-steer', 'go on', 'hello'])
}, { FAKE_SETTINGS: 'claude' }))

it('declines a request and tells the agent what to do instead', () => open(async s => {
  const turn = s.prompt('permission')
  await status(s, 'permission')
  const { id } = s.model.items.at(-1)!
  expect(await s.redirect('99', 'other')).toBe(false)
  expect(s.status).toBe('permission')
  expect(await s.redirect(id, 'Use the test database')).toBe(true)
  await turn
  await status(s, 'idle')
  const item = s.model.items[Number(id)]
  if (item.kind !== 'permission') throw Error()
  expect(item.options.find(o => o.optionId === item.resolved)?.kind).toBe('reject_once')
  expect(users(s)).toEqual(['permission', 'Use the test database'])
}))

it('returns to Manual when a plan asks for Auto and the model has none', () => open(async s => {
  const turn = s.prompt('claude-plan')
  await status(s, 'permission')
  await s.choose(s.model.items.at(-1)!.id, 0)
  await turn
  await status(s, 'idle')
  expect(s.header.mode).toBe('default')
  expect(s.model.items.at(-1)).toMatchObject({ kind: 'notice', text: expect.stringContaining('Switched to Manual') })
  await s.prompt('hello')
  expect(s.status).toBe('idle')
}, { FAKE_SETTINGS: 'claude', FAKE_NO_AUTO: '1' }))

it('can be stopped when a setting never gets its answer', () => open(async s => {
  const turn = s.prompt('wait-steer')
  await status(s, 'running')
  void s.configure({ mode: 'plan' })
  await s.interject('go on')
  await new Promise(resolve => setTimeout(resolve, 200))
  expect(s.status).toBe('running')
  await s.cancel()
  expect(s.status).toBe('stopping')
  await vi.waitFor(() => expect(s.status).toBe('failed'), { timeout: 7000 })
  await turn
}, { FAKE_SETTINGS: 'claude', FAKE_NO_ANSWER: '1' }), 15_000)

it('shows what a Write replaces, not only its new text', () => open(async s => {
  const turn = s.prompt('claude-write')
  await status(s, 'permission')
  const item = s.model.items.at(-1)!
  expect(s.model.items.find(i => i.kind === 'tool')).toMatchObject({ diffs: [{ added: 1, removed: 3 }] })
  await s.choose(item.id, 0)
  await turn
}))

it('gives the instructions back when the agent cannot take them', () => open(async (s, drafts) => {
  const turn = s.prompt('permission-twice')
  await status(s, 'permission')
  const [first] = s.model.items.filter(i => i.kind === 'permission')
  await vi.waitFor(() => expect(s.model.items.filter(i => i.kind === 'permission')).toHaveLength(2))
  expect(await s.redirect(first.id, 'Use the test database')).toBe(true)
  expect(s.hasQueuedPrompt).toBe(true)
  await s.cancel()
  await turn
  expect(drafts).toEqual([{ text: 'Use the test database' }])
}))

it('takes the code fence off command output, of any length', () => {
  const t = new Transcript(() => {})
  const update = (text: string) => t.update({ sessionUpdate: 'tool_call', toolCallId: 'a', kind: 'execute', title: 'ls', content: [{ type: 'content', content: { type: 'text', text } }] })
  update('````console\na\n```\nb\n````')
  expect(t.items[0]).toMatchObject({ output: 'a\n```\nb' })
  update('plain ``` text')
  expect(t.items[0]).toMatchObject({ output: 'plain ``` text' })
})

it('marks a replayed response again, also when the same text comes twice', () => {
  const saved = new Map<string, unknown>()
  const state = { get: (key: string) => saved.get(key), update: async (key: string, value: unknown) => { saved.set(key, value) } } as unknown as Memento
  const replay = () => {
    const model = new Transcript(index => bookmarks.restore(account(), session, index))
    const session = { sessionId: 's', model } as unknown as Session
    const bookmarks = new Bookmarks(state)
    for (const text of ['Done.', 'Other', 'Done.\n']) {
      model.begin('go')
      for (const part of [text.slice(0, 2), text.slice(2)]) model.update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: part } })
    }
    model.finish()
    return { bookmarks, session, marked: () => model.items.filter(i => i.kind === 'assistant' && i.bookmark).map(i => i.id) }
  }
  const first = replay()
  expect(first.marked()).toEqual([])
  first.bookmarks.set(account(), first.session, 5, true)
  expect(replay().marked()).toEqual(['5'])
  expect(JSON.stringify([...saved])).not.toContain('Done')
})

it('không lấy lời báo trước của một việc bị lỗi làm câu trả lời', () => {
  const text = (...items: object[]) => answer({ session: { model: { items } } } as unknown as Job)
  const plan = { kind: 'assistant', markdown: 'I will check.' }, tool = { kind: 'tool' }, error = { kind: 'error', message: 'Stopped' }
  expect(text({ kind: 'user' }, plan, tool, error)).toBe('Stopped')
  expect(text({ kind: 'user' }, plan, tool, { kind: 'assistant', markdown: 'Half' }, error)).toBe('Half')
  expect(text({ kind: 'user' }, plan, tool)).toBe('I will check.')
})
