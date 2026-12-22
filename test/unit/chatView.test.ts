import { randomUUID } from 'node:crypto'
import { ChatState, source } from '../../webview/chat/state'
import { owner } from '../../src/chat/tabs'
import type { Team } from '../../src/chat/proposals'
import type { LaunchSpec } from '../../src/chat/agents'
import type { Account } from '../../src/core/types'
import type { Tab } from '../../src/chat/protocol'
import { Diffs } from '../../src/chat/ui/diff'
import { resolve } from 'node:path'
import type { ExtensionContext, WebviewView } from 'vscode'
import { expect, it, vi } from 'vitest'
import { ChatView } from '../../src/chat/view'
import { Session } from '../../src/chat/session'
import { createProviders } from '../../src/providers'
import { account, home, Memory } from './helpers'

const host = vi.hoisted(() => {
  const subscription = () => ({ dispose() {} })
  const view = {
    webview: { asWebviewUri: String, onDidReceiveMessage: vi.fn<(listener: (message: unknown) => void) => ReturnType<typeof subscription>>(subscription), postMessage: vi.fn() },
    visible: true, onDidDispose: vi.fn(), onDidChangeVisibility: vi.fn<(listener: () => void) => ReturnType<typeof subscription>>(subscription)
  }
  return {
    /** Added to each launch. */
    spec: {} as Partial<LaunchSpec>,
    view, EventEmitter: class { dispose() {} }, Uri: { joinPath: () => 'resource' }, commands: { executeCommand: vi.fn() }, l10n: { t: (s: string) => s },
    window: { showWarningMessage: vi.fn(), showInformationMessage: vi.fn<(message: string, ...items: string[]) => Promise<string | undefined>>(async () => undefined),
      state: { focused: true }, tabGroups: { onDidChangeTabs: subscription }, onDidChangeWindowState: subscription },
    workspace: {
      isTrusted: true, workspaceFolders: [] as { uri: { fsPath: string; scheme: string } }[],
      registerTextDocumentContentProvider: subscription, registerFileSystemProvider: subscription, onDidCloseTextDocument: subscription,
      onDidChangeConfiguration: subscription, getConfiguration: () => ({ get: (_: string, value: boolean) => value })
    }
  }
})
vi.mock('vscode', () => host)
vi.mock('../../src/chat/agents', async importOriginal => ({
  ...await importOriginal<typeof import('../../src/chat/agents')>(),
  launchSpec: async (_: string, a: Account) => a.id === 'unavailable' ? undefined : ({
    file: process.execPath, args: [resolve('test/fakes/acpAgent.mjs')], mode: a.provider === 'codex' ? 'read-only' : 'default',
    classify: (error: { code: number }) => error.code === -32003 ? 'quota' : undefined,
    env: process.env.FAKE_LOCK ? { FAKE_LOCK: process.env.FAKE_LOCK } : {},
    ...host.spec
  })
}))

function setup(state = new Memory(), others: Account[] = []) {
  host.workspace.workspaceFolders = [{ uri: { fsPath: home, scheme: 'file' } }]
  const a = account()
  const context = { workspaceState: state, globalState: new Memory(), globalStorageUri: { fsPath: home }, subscriptions: [] } as unknown as ExtensionContext
  const providers = createProviders(vi.fn(), vi.fn(), () => false,
    { isolatedAccounts: () => false, linkHomeEntries: () => [] }, () => false)
  const terminal = vi.fn()
  const chat = new ChatView(context, () => [a, ...others], providers, vi.fn(), terminal, vi.fn(), id => ({ accountId: id, status: 'ok', fetchedAt: 1,
    windows: [{ key: 'five_hour', label: '', windowMinutes: 300, usedPercent: 40 },
      { key: 'seven_day', label: '', windowMinutes: 10080, usedPercent: 70 },
      { key: 'seven_day_opus', label: 'opus', windowMinutes: 10080, usedPercent: 10 }] }))
  const records = () => state.get<{ tabs: { id: string; sessionId: string; empty?: boolean }[] }>('agentAccounts.chat.v1')?.tabs
  function attach() {
    chat.resolveWebviewView(host.view as unknown as WebviewView)
    const receive = host.view.webview.onDidReceiveMessage.mock.calls.at(-1)![0]
    receive({ type: 'ready' })
    return receive
  }
  const latest = () => host.view.webview.postMessage.mock.calls.filter(([m]) => m.tabs).at(-1)?.[0].tabs[0] as Tab
  return { chat, a, records, attach, latest, terminal }
}

it('chặn mở chat kể cả khi có tài khoản và thư mục nhưng workspace chưa tin cậy', async () => {
  const { chat, a } = setup()
  host.workspace.isTrusted = false
  try {
    expect(await chat.open(a.id)).toBeUndefined()
    expect(host.window.showWarningMessage).toHaveBeenCalledWith(expect.stringContaining('trusted folder'))
  } finally {
    host.workspace.isTrusted = true
    await chat.dispose()
  }
})

it('giữ trạng thái khi đóng một trong hai tab bận, phát đúng một lần mỗi lượt kể cả hủy và lỗi', async () => {
  const { chat, a, records, attach } = setup()
  const ended = vi.fn()
  chat.onTurnEnded(ended)
  const states: boolean[] = []
  chat.onActivity(() => states.push(chat.isRunning(a.id)))
  try {
    await chat.open(a.id)
    await chat.open(a.id)
    await vi.waitFor(() => expect(records()).toHaveLength(2), { timeout: 5000 })
    const [one, two] = records()!
    const receive = attach()
    receive({ type: 'prompt', tab: one.id, text: 'wait' })
    receive({ type: 'prompt', tab: two.id, text: 'permission' })
    expect(chat.isRunning('other')).toBe(false)
    expect(states).toEqual([true, true])
    receive({ type: 'close', tab: one.id })
    expect(states.at(-1)).toBe(true)
    receive({ type: 'cancel', tab: two.id })
    await vi.waitFor(() => expect(ended).toHaveBeenCalledTimes(2))
    expect(states.at(-1)).toBe(false)
    receive({ type: 'prompt', tab: two.id, text: 'error' })
    await vi.waitFor(() => expect(ended).toHaveBeenCalledTimes(3))
    expect(ended.mock.calls).toEqual([[a.id], [a.id], [a.id]])
    expect(states.at(-1)).toBe(false)
  } finally { await chat.dispose() }
})

it('resolve lại giữ phiên đang bận, gửi đủ lịch sử và không mở thêm agent', async () => {
  const { chat, a, records, attach } = setup()
  const start = vi.spyOn(Session.prototype, 'start')
  try {
    const receive = attach()
    await chat.open(a.id)
    expect(host.commands.executeCommand).toHaveBeenCalledWith('agentAccounts.chatView.focus')
    await vi.waitFor(() => expect(records()).toHaveLength(1), { timeout: 5000 })
    const [{ id }] = records()!
    receive({ type: 'prompt', tab: id, text: 'wait' })
    host.view.onDidDispose.mock.calls.at(-1)![0]()
    expect(chat.isRunning(a.id)).toBe(true)
    host.view.webview.postMessage.mockClear()
    attach()
    expect(host.view.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: 'snapshot', active: id, patches: [{ tab: id, items: expect.arrayContaining([
        expect.objectContaining({ kind: 'user', text: 'wait' })
      ]) }]
    }))
    expect(start).toHaveBeenCalledOnce()
    host.view.onDidDispose.mock.calls.at(-1)![0]()
    await chat.closeAccount(a.id)
    expect(records()).toEqual([])
    attach()
    expect(start).toHaveBeenCalledOnce()
  } finally { start.mockRestore(); await chat.dispose() }
})

it('reload giữ nguyên hai mã phiên và tab đang chọn cả khi resolve lại trong lúc nạp', async () => {
  const state = new Memory()
  const { chat, a, records, attach } = setup(state)
  try {
    await chat.open(a.id)
    await chat.open(a.id)
    await vi.waitFor(() => expect(records()).toHaveLength(2), { timeout: 5000 })
    attach()({ type: 'select', tab: records()![0].id })
  } finally { await chat.dispose() }
  const saved = records()!
  const next = setup(state)
  const start = vi.spyOn(Session.prototype, 'start')
  try {
    host.view.webview.postMessage.mockClear()
    next.attach()
    host.view.onDidDispose.mock.calls.at(-1)![0]()
    next.attach()
    expect(start.mock.calls.map(([, load]) => load)).toEqual(saved.map(r => r.sessionId))
    expect(records()).toEqual(saved)
    expect(host.view.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: 'snapshot', active: saved[0].id
    }))
  } finally { start.mockRestore(); await next.chat.dispose() }
})

it('reopens an unavailable legacy startup tab and accepts prompts without touching another tab’s history', async () => {
  const state = new Memory()
  const stale = randomUUID(), existing = randomUUID()
  const saved = (id: string, sessionId: string) => ({ id, group: id, owner: owner(account()), cwd: home, sessionId })
  await state.update('agentAccounts.chat.v1', { version: 2, active: stale,
    tabs: [saved(stale, 'fake-901'), saved(existing, 'fake-900')] })
  const { chat, attach, records } = setup(state)
  const start = vi.spyOn(Session.prototype, 'start')
  const wait = (assertion: () => void) => vi.waitFor(assertion, { timeout: 5000 })
  const session = (i: number) => start.mock.instances[i] as Session
  try {
    const receive = attach()
    await wait(() => {
      expect(session(0).status).toBe('idle')
      expect(session(1).status).toBe('idle')
      expect(records()?.[0]).toMatchObject({ id: stale, sessionId: session(0).sessionId, empty: true })
    })
    expect(session(0).sessionId).not.toBe('fake-901')
    expect(session(0).model.items.map(i => i.kind)).toEqual(['notice'])
    expect(session(0).header.mode).toBe('default')
    expect(session(1).sessionId).toBe('fake-900')
    expect(session(1).model.items.some(i => i.kind === 'user')).toBe(true)
    receive({ type: 'prompt', tab: stale, text: 'ui-header' })
    await wait(() => {
      expect(session(0).header.context?.used).toBe(25)
      expect(records()?.[0].empty).toBeUndefined()
    })
  } finally { await chat.dispose(); start.mockRestore() }
})

it.each([['fake-902', 'auth'], ['fake-903', 'error'], ['fake-904', 'error']])
  ('does not replace %s after authentication failure, an unrelated missing resource, or partial history', async (id, kind) => {
    const state = new Memory()
    const tab = randomUUID()
    await state.update('agentAccounts.chat.v1', { version: 2, active: tab,
      tabs: [{ id: tab, owner: owner(account()), cwd: home, sessionId: id }] })
    const { chat, attach, latest, records } = setup(state)
    try {
      attach()
      await vi.waitFor(() => expect(latest()?.status).toBe('failed'), { timeout: 5000 })
      expect(records()?.[0]).toMatchObject({ id: tab, sessionId: id })
      expect(host.view.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({
        patches: [expect.objectContaining({ tab, items: expect.arrayContaining([expect.objectContaining({ kind })]) })]
      }))
    } finally { await chat.dispose() }
  })

it('giới hạn focus theo view, giữ patch khi ẩn và không gửi lại lịch sử khi hiện', async () => {
  const { chat, attach } = setup()
  const { view, commands } = host
  const focus = { type: 'focus', focused: true }
  const last = () => commands.executeCommand.mock.calls.at(-1)
  try {
    const receive = attach()
    const visibility = view.onDidChangeVisibility.mock.calls.at(-1)![0]
    receive(focus)
    expect(last()).toEqual(['setContext', 'agentAccounts.chatFocused', true])
    view.visible = false
    visibility()
    expect(last()).toEqual(['setContext', 'agentAccounts.chatFocused', false])
    receive(focus)
    expect(last()).toEqual(['setContext', 'agentAccounts.chatFocused', false])
    view.webview.postMessage.mockClear()
    chat.refresh()
    await vi.waitFor(() => expect(view.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'patch' })))
    view.visible = true
    visibility()
    expect(last()).toEqual(['setContext', 'agentAccounts.chatVisible', true])
    expect(view.webview.postMessage).toHaveBeenCalledOnce()
    view.onDidDispose.mock.calls.at(-1)![0]()
    receive(focus)
    expect(last()).toEqual(['setContext', 'agentAccounts.chatFocused', false])
  } finally { view.visible = true; await chat.dispose() }
})

it('host chặn lệnh chưa quảng bá và lệnh nội bộ qua prompt, không tạo phiên khi mất trust', async () => {
  const { chat, a, records, attach } = setup()
  try {
    const receive = attach()
    await chat.open(a.id)
    await vi.waitFor(() => expect(records()).toHaveLength(1), { timeout: 5000 })
    const tab = records()![0].id
    for (const text of ['/status', '/help', '/new', '/mode auto']) {
      host.view.webview.postMessage.mockClear()
      receive({ type: 'prompt', tab, text })
      expect(host.view.webview.postMessage).toHaveBeenCalledWith({ type: 'submitted', tab, accepted: false, unknownCommand: true })
    }
    host.workspace.isTrusted = false
    receive({ type: 'newSession', tab })
    expect(records()).toHaveLength(1)
  } finally {
    host.workspace.isTrusted = true
    await chat.dispose()
  }
})

it('đọc v1, giữ đoạn khi mở lỗi, tách event, diff, quyền và resume theo phiên', async () => {
  const state = new Memory()
  const tab = randomUUID()
  await state.update('agentAccounts.chat.v1', { active: tab, tabs: [
    { id: tab, owner: owner(account()), cwd: home, sessionId: 'fake-33' }
  ] })
  const { chat, latest, attach, terminal } = setup(state, [account('unavailable'), account('b', 'codex')])
  const start = vi.spyOn(Session.prototype, 'start')
  const diff = vi.spyOn(Diffs.prototype, 'open').mockResolvedValue()
  try {
    const receive = attach()
    const wait = (fn: () => void) => vi.waitFor(fn, { timeout: 4000 })
    await wait(() => expect(latest()?.status).toBe('idle'))
    const [a, missing, b] = latest().accounts!
    expect(a.current).toBe(true)
    receive({ type: 'switch', tab, account: missing.id })
    await wait(() => expect(latest().warning).toBeTruthy())
    expect(latest().route).toBe(tab)
    expect(latest().segments).toHaveLength(1)
    const first = start.mock.instances[0] as Session
    const addDiff = (s: Session, path: string) => s.model.update({
      sessionUpdate: 'tool_call', title: path, toolCallId: '1', kind: 'edit',
      content: [{ type: 'diff', path, oldText: 'a', newText: 'b' }]
    })
    addDiff(first, 'a.ts')
    receive({ type: 'prompt', tab, text: 'wait' })
    receive({ type: 'enqueue', tab, text: 'must not replay' })
    receive({ type: 'switch', tab, account: b.id })
    expect(start).toHaveBeenCalledTimes(2)
    receive({ type: 'cancel', tab })
    await wait(() => expect(first.status).toBe('idle'))
    receive({ type: 'switch', tab, account: b.id })
    await wait(() => expect(latest().segments).toHaveLength(2))
    const next = latest().route!
    expect(latest().id).toBe(tab)
    expect(start.mock.calls[2][1]).toBeUndefined()
    const second = start.mock.instances[2] as Session
    expect(first.lifetime.signal.aborted).toBe(true)
    addDiff(second, 'b.ts')
    const old = first.model.items.find(i => i.kind === 'tool')!
    receive({ type: 'openDiff', id: old.id, tab, index: 0 })
    receive({ type: 'openDiff', id: '0', tab: next, index: 0 })
    expect(diff.mock.calls.map(([d]) => d.path)).toEqual(['a.ts', 'b.ts'])
    receive({ type: 'prompt', tab, text: 'stale', handoff: 'private' })
    receive({ type: 'resume', tab })
    expect(second.model.items).toHaveLength(1)
    expect(terminal).not.toHaveBeenCalled()
    receive({ type: 'prompt', tab: next, text: 'permission' })
    await wait(() => expect(second.status).toBe('permission'))
    const item = second.model.items.at(-1)!
    if (item.kind !== 'permission') throw Error()
    const option = item.options.findIndex(o => o.kind === 'reject_once')
    receive({ type: 'permission', id: item.id, tab, option })
    receive({ type: 'switch', tab: next, account: a.id })
    expect(second.status).toBe('permission')
    receive({ type: 'permission', id: item.id, tab: next, option })
    await wait(() => expect(second.status).toBe('idle'))
    receive({ type: 'resume', tab: next })
    await wait(() => expect(terminal).toHaveBeenCalledWith('b', { cwd: home, sessionId: second.sessionId }))
    expect(JSON.stringify(state.data.get('agentAccounts.chat.v1'))).not.toContain('private')
  } finally { await chat.dispose(); start.mockRestore(); diff.mockRestore() }
})

it('giữ nháp, bỏ chuyển giao khi đổi đích và định tuyến patch muộn cùng số thứ tự', () => {
  const state = new ChatState()
  const [tab, b] = [randomUUID(), randomUUID()]
  const patch = (route: string, target: string, text: string) => {
    const segments = (route === b ? [tab, b] : [tab]).map(id => ({ id, label: 'agent' }))
    state.receive({ type: 'patch', tabs: [{ id: tab, route, segments, status: 'idle' } as Tab], active: tab,
      patches: [{ tab: target, items: [{ id: '0', kind: 'assistant', streaming: false, markdown: text }] }] })
  }
  patch(tab, tab, 'A')
  const current = state.sessions.get(tab)!
  current.handoff = current.preview = 'chỉ A'
  current.text = 'draft'
  patch(b, b, 'B')
  patch(b, tab, 'late A')
  expect(current.handoff + current.preview).toBe('')
  expect(current.text).toBe('draft')
  expect(current.items.filter(i => i.kind === 'assistant').map(i => [i.markdown, source(i, '')]))
    .toEqual([['late A', { tab, id: '0' }], ['B', { tab: b, id: '0' }]])
})

it('sau reload chỉ chặn ghi khi tab khác đang làm việc hoặc chưa đóng xong, bỏ qua lịch sử chưa mở', async () => {
  const state = new Memory()
  const tab = randomUUID(), archive = randomUUID(), other = randomUUID()
  const busy = account('busy')
  await state.update('agentAccounts.chat.v1', { version: 2, active: tab, tabs: [
    { id: tab, group: tab, owner: owner(account()), cwd: home, sessionId: 'fake-20' },
    { id: archive, group: archive, owner: owner(account()), cwd: home, sessionId: 'fake-21', archived: true },
    { id: other, group: other, owner: owner(busy), cwd: home, sessionId: 'fake-22' }
  ] })
  const { chat, latest, attach, records } = setup(state, [account('writer'), busy])
  const start = vi.spyOn(Session.prototype, 'start')
  const wait = (fn: () => void) => vi.waitFor(fn, { timeout: 4000 })
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  try {
    const receive = attach()
    await wait(() => expect(latest()?.status).toBe('idle'))
    expect(start.mock.calls.map(call => call[1])).toEqual(['fake-20', 'fake-22'])
    const session = start.mock.instances[1] as Session
    await wait(() => expect(session.status).toBe('idle'))
    receive({ type: 'createTask', tab })
    await wait(() => expect(latest().proposals).toHaveLength(1))
    const run = { type: 'runTask', tab, id: latest().proposals![0].id, account: latest().accounts![1].id,
      access: 'write', value: { title: 'Ghi', task: 'wait' } }
    receive({ type: 'prompt', tab: other, text: 'permission' })
    await wait(() => expect(session.status).toBe('permission'))
    receive(run)
    await wait(() => expect(latest().warning).toContain('edit files'))
    expect(start).toHaveBeenCalledTimes(2)

    const dispose = session.dispose.bind(session)
    const closing = vi.spyOn(session, 'dispose').mockImplementationOnce(async () => { await gate; await dispose() })
    const done = chat.closeAccount(busy.id)
    await wait(() => expect(closing).toHaveBeenCalledOnce())
    expect(records()?.map(r => r.id)).toEqual([tab, archive])
    receive(run)
    expect(start).toHaveBeenCalledTimes(2)
    release()
    await done

    receive(run)
    await wait(() => expect(latest().jobs?.[0].status).toBe('running'))
    expect(latest().warning).toBeUndefined()
    expect(start).toHaveBeenCalledTimes(3)
  } finally { release(); start.mockRestore(); await chat.dispose() }
})

it('tells the main agent about accounts and models, and refuses an unknown choice', async () => {
  const work = { ...account('b', 'codex'), label: "Work's" }
  const { chat, latest, attach, a } = setup(new Memory(), [work])
  const start = vi.spyOn(Session.prototype, 'start')
  try {
    attach()
    await chat.open(a.id)
    await vi.waitFor(() => expect(latest()?.status).toBe('idle'), { timeout: 4000 })
    const { team } = start.mock.instances[0] as unknown as { team: Team }
    const { accounts, providers } = JSON.parse(team.agents())
    expect(accounts).toMatchObject([
      { provider: 'claude', current: true, status: 'available', usage: [
        { window: '5 hours', usedPercent: 40 }, { window: 'Week', usedPercent: 70 }, { window: 'opus · Week', usedPercent: 10 }] },
      { provider: 'codex', name: "Work's", access: 'read-only', shell: "CODEX_HOME='" + work.homeDir + "'" }])
    expect(accounts[0].shell).toBeUndefined()
    expect(providers.claude.models).toContainEqual({ id: 'large', name: 'Large' })
    const task = { title: 'Test', task: 'Read' }
    expect(team.propose({ ...task, account: 'other' })).toEqual({ error: expect.stringContaining('Unknown account') })
    expect(team.propose({ ...task, model: 'large' })).toEqual({ error: expect.stringContaining('Choose an account') })
    expect(team.propose({ ...task, account: accounts[0].account, model: 'gpt' })).toEqual({ error: 'Unknown model. Available: small, large' })
    // A task that can edit files, or that has no account, waits for the user.
    const state = (task: Parameters<Team['propose']>[0]) => {
      const result = team.propose(task)
      return 'error' in result ? result.error : result.state
    }
    expect(state({ ...task, account: accounts[0].account, model: 'LARGE' })).toBe('pending')
    expect(state(task)).toBe('pending')
    expect(start).toHaveBeenCalledOnce()
    // No Codex session has reported its models yet, so the task checks this one when it starts.
    const wait = { title: 'Wait', task: 'wait', account: accounts[1].account }
    expect(state({ ...wait, model: 'gpt-6.2-sol', effort: 'high' })).toBe('started')
    // At most four tasks run at once. The next one waits.
    for (let i = 0; i < 3; i++) expect(state(wait)).toBe('started')
    expect(state(wait)).toBe('pending')
    await vi.waitFor(() => expect(latest().jobs?.map(job => job.status)).toEqual(['failed', 'running', 'running', 'running']), { timeout: 4000 })
    expect(latest().proposals).toMatchObject([{ account: accounts[0].account, model: 'large' }, { title: 'Test' }, { title: 'Wait' }])
  } finally { start.mockRestore(); await chat.dispose() }
})

it('brings the result of a task back to the main agent only when the user allows it', async () => {
  const { chat, latest, attach, a } = setup(new Memory(), [account('b', 'codex')])
  const start = vi.spyOn(Session.prototype, 'start')
  const wait = (fn: () => void) => vi.waitFor(fn, { timeout: 8000 })
  try {
    const receive = attach()
    await chat.open(a.id)
    await wait(() => expect(latest()?.status).toBe('idle'))
    const main = start.mock.instances[0] as Session
    const { team } = main as unknown as { team: Team }
    const target = JSON.parse(team.agents()).accounts[1].account
    const propose = () => {
      const result = team.propose({ title: 'Look', task: 'ui-header', account: target })
      if ('error' in result) throw Error(result.error)
      return result
    }
    const first = propose()
    expect(first).toMatchObject({ state: 'started', report: false })
    expect(team.read(first.id)).toEqual({ error: expect.stringContaining('not allowed') })
    await wait(() => expect(latest().jobs?.[0].status).toBe('completed'))
    receive({ type: 'report', tab: latest().route, on: true })
    const second = propose()
    expect(second.report).toBe(true)
    await wait(() => expect(main.model.items.some(i => i.kind === 'user' && i.text === 'Results of {0}')).toBe(true))
    expect(team.read(second.id)).toContain('Outcome: completed')
    expect(team.read('unknown')).toEqual({ error: 'Unknown task.' })
    expect(main.model.items.filter(i => i.kind === 'user')).toHaveLength(1)
    // The choice also applies to the next conversation.
    await chat.open(a.id)
    const tabs = () => host.view.webview.postMessage.mock.calls.filter(([m]) => m.tabs).at(-1)?.[0].tabs as Tab[]
    await wait(() => expect(tabs()).toHaveLength(2))
    expect(tabs()[1].report).toBe(true)
  } finally { start.mockRestore(); await chat.dispose() }
}, 20000)

it('calls the user only when the chat is out of sight, and opens the right tab', async () => {
  const { chat, latest, attach, a } = setup()
  const { showInformationMessage } = host.window
  showInformationMessage.mockClear()
  const wait = (fn: () => void) => vi.waitFor(fn, { timeout: 4000 })
  try {
    const receive = attach()
    await chat.open(a.id)
    await wait(() => expect(latest()?.status).toBe('idle'))
    const tab = latest().route!
    receive({ type: 'prompt', tab, text: 'permission' })
    await wait(() => expect(latest().status).toBe('permission'))
    expect(showInformationMessage).not.toHaveBeenCalled()
    expect((host.view as unknown as WebviewView).badge).toBeUndefined()
    receive({ type: 'cancel', tab })
    await wait(() => expect(latest().status).toBe('idle'))
    expect((host.view as unknown as WebviewView).badge).toBeUndefined()
    host.window.state.focused = false
    showInformationMessage.mockResolvedValueOnce('Show')
    host.commands.executeCommand.mockClear()
    receive({ type: 'prompt', tab, text: 'permission' })
    await wait(() => expect(showInformationMessage).toHaveBeenCalledWith('{0} needs your answer.', 'Show'))
    await wait(() => expect((host.view as unknown as WebviewView).badge).toMatchObject({ value: 1 }))
    await wait(() => expect(host.commands.executeCommand).toHaveBeenCalledWith('agentAccounts.chatView.focus'))
    receive({ type: 'cancel', tab })
    await wait(() => expect(latest().status).toBe('idle'))
    receive({ type: 'prompt', tab, text: 'ui-header' })
    await wait(() => expect(showInformationMessage).toHaveBeenCalledWith('{0} has finished.', 'Show'))
    await wait(() => expect((host.view as unknown as WebviewView).badge).toMatchObject({ value: 1 }))
  } finally { host.window.state.focused = true; await chat.dispose() }
})

it('never shows a link that an agent put into a task title', async () => {
  const { chat, latest, attach, a } = setup(new Memory(), [account('b', 'codex')])
  const start = vi.spyOn(Session.prototype, 'start')
  host.window.showInformationMessage.mockClear()
  try {
    attach()
    await chat.open(a.id)
    await vi.waitFor(() => expect(latest()?.status).toBe('idle'), { timeout: 4000 })
    const { team } = start.mock.instances[0] as unknown as { team: Team }
    host.window.state.focused = false
    vi.spyOn(host.l10n, 't').mockImplementation((s: string, ...args: unknown[]) => s.replace('{0}', String(args[0])))
    team.propose({ title: '[Open](command:workbench.action.quit)', task: 'ui-header', account: JSON.parse(team.agents()).accounts[1].account })
    await vi.waitFor(() => expect(host.window.showInformationMessage).toHaveBeenCalled(), { timeout: 8000 })
    expect(host.window.showInformationMessage.mock.calls[0][0]).toBe('The task "[Open] (command:workbench.action.quit)" has ended.')
  } finally { host.window.state.focused = true; vi.mocked(host.l10n.t).mockRestore(); start.mockRestore(); await chat.dispose() }
}, 15000)

it('gives an unsent message back, also when the webview opens later', async () => {
  const { chat, latest, attach, a } = setup()
  const wait = (fn: () => void) => vi.waitFor(fn, { timeout: 4000 })
  const drafts = () => host.view.webview.postMessage.mock.calls.filter(([m]) => m.type === 'draft').map(([m]) => m.text)
  try {
    const receive = attach()
    await chat.open(a.id)
    await wait(() => expect(latest()?.status).toBe('idle'))
    const tab = latest().route!
    host.view.webview.postMessage.mockClear()
    receive({ type: 'prompt', tab, text: 'wait' })
    receive({ type: 'enqueue', tab, text: 'ui-header' })
    await wait(() => expect(latest().queuedText).toBe('ui-header'))
    receive({ type: 'unqueue', tab, now: false })
    expect(drafts()).toEqual(['ui-header'])
    receive({ type: 'enqueue', tab, text: 'again' })
    await wait(() => expect(latest().queuedText).toBe('again'))
    host.view.onDidDispose.mock.calls.at(-1)![0]()
    const { session } = chat['entries'].get(latest().id)!.current!
    await session.cancel()
    await wait(() => expect(session.status).toBe('idle'))
    expect(drafts()).toEqual(['ui-header'])
    attach()
    expect(drafts()).toEqual(['ui-header', 'again'])
  } finally { await chat.dispose() }
})

it('chặn duyệt trùng, khóa ghi, tách hạn mức, hủy và xóa tài khoản, reload không chạy lại việc', async () => {
  const state = new Memory()
  const b = account('b', 'codex'), d = account('d')
  const { chat, latest, attach, a } = setup(state, [b, d])
  const start = vi.spyOn(Session.prototype, 'start')
  try {
    const receive = attach()
    await chat.open(a.id)
    const wait = (fn: () => void) => vi.waitFor(fn, { timeout: 4000 })
    await wait(() => expect(latest()?.status).toBe('idle'))
    const tab = latest().route!
    const [first, read, writer] = latest().accounts!
    for (let i = 0; i < 6; i++) receive({ type: 'createTask', tab })
    await wait(() => expect(latest().proposals).toHaveLength(6))
    const ids = latest().proposals!.map(p => p.id)
    const run = (i: number, key: string, task: string, access = 'read') =>
      receive({ type: 'runTask', id: ids[i], tab, account: key, access, value: { title: 'Job ' + i, task } })
    receive({ type: 'rejectTask', tab, id: ids[0] })
    run(0, read.id, 'wait')
    run(1, writer.id, 'wait')
    run(1, writer.id, '/help', 'write')
    expect(start).toHaveBeenCalledOnce()
    run(1, writer.id, 'permission', 'write')
    run(1, writer.id, 'permission', 'write')
    run(2, first.id, 'wait', 'write')
    run(3, read.id, 'wait')
    run(4, read.id, 'error')
    expect(start).toHaveBeenCalledTimes(4)
    await wait(() => expect(latest().jobs?.map(j => j.status)).toEqual(['permission', 'running', 'quota']))
    expect(latest().warning).toBeUndefined()
    run(2, first.id, 'wait', 'write')
    await wait(() => expect(latest().warning).toContain('edit files'))
    receive({ type: 'cancel', tab: ids[3] })
    await wait(() => expect(latest().jobs?.[1].status).toBe('cancelled'))
    expect(chat.isRunning('d')).toBe(true)
    run(5, read.id, 'permission')
    await wait(() => expect(latest().jobs?.[3].status).toBe('permission'))
    const job = start.mock.instances[4] as Session
    const card = job.model.items.at(-1)!
    expect(card.kind === 'permission' && card.options.every(o => o.kind.startsWith('reject'))).toBe(true)
    await chat.closeAccount('d')
    expect(chat.isRunning('d')).toBe(false)
    expect(chat.isRunning('b')).toBe(true)
    await chat.closeAccount('a')
    await wait(() => expect(latest().archived).toBe(true))
    expect(chat.isRunning('b')).toBe(true)
    await chat.dispose()
    const restored = setup(state, [b, d])
    try {
      const again = restored.attach()
      expect(start).toHaveBeenCalledTimes(5)
      expect(restored.latest().jobs?.at(-1)?.status).toBe('interrupted')
      again({ type: 'openJob', tab: ids[5] })
      again({ type: 'openJob', tab: ids[5] })
      expect(start).toHaveBeenCalledTimes(6)
      expect(start.mock.calls.at(-1)?.[1]).toBe(job.sessionId)
      host.workspace.isTrusted = false
      again({ type: 'runTask', tab, id: ids[2], account: read.id, access: 'read', value: { title: 'Job', task: 'wait' } })
      expect(start).toHaveBeenCalledTimes(6)
    } finally { host.workspace.isTrusted = true; await restored.chat.dispose() }
  } finally { start.mockRestore(); await chat.dispose() }
})

it('restarts a conversation with the same CLI session, keeps its place, and can try again', { timeout: 20_000 }, async () => {
  // Codex refuses a second process on one conversation.
  vi.stubEnv('FAKE_LOCK', home)
  const { chat, a, records, attach, latest } = setup()
  try {
    await chat.open(a.id)
    await vi.waitFor(() => expect(records()).toHaveLength(1), { timeout: 5000 })
    const receive = attach()
    await vi.waitFor(() => expect(latest().status).toBe('idle'))
    const { id, route } = latest()
    receive({ type: 'prompt', tab: route, text: 'Fix the cart\nand more' })
    await vi.waitFor(() => expect(latest()).toMatchObject({ status: 'idle', title: 'Fix the cart' }))
    const session = records()![0].sessionId
    receive({ type: 'prompt', tab: route, text: 'wait' })
    await vi.waitFor(() => expect(latest().status).toBe('running'))
    receive({ type: 'restart', tab: route })
    expect(latest().route).toBe(route)
    receive({ type: 'cancel', tab: route })
    await vi.waitFor(() => expect(latest().status).toBe('idle'))
    receive({ type: 'restart', tab: route })
    await vi.waitFor(() => {
      expect(latest()).toMatchObject({ id, status: 'idle' })
      expect(latest().route).not.toBe(route)
    }, { timeout: 5000 })
    expect(latest().segments).toHaveLength(1)
    expect(records()).toEqual([expect.objectContaining({ sessionId: session })])
    // Another program holds the conversation now. The user can try again with the same account.
    const second = latest().route!
    const kill = chat as unknown as { stop(part: unknown): Promise<void> }
    const stop = vi.spyOn(kill, 'stop').mockImplementationOnce(async () => {})
    receive({ type: 'restart', tab: second })
    await vi.waitFor(() => expect(latest()).toMatchObject({ archived: true, warning: expect.stringContaining('try again') }), { timeout: 5000 })
    stop.mockRestore()
    const c = [...(chat as unknown as { entries: Map<string, { current: unknown }> }).entries.values()][0]
    await kill.stop(c.current)
    receive({ type: 'switch', tab: latest().route, account: latest().accounts![0].id })
    await vi.waitFor(() => expect(latest()).toMatchObject({ archived: false, status: 'idle' }), { timeout: 5000 })
    expect(records()).toEqual([expect.objectContaining({ sessionId: session })])
  } finally {
    await chat.dispose()
    vi.stubEnv('FAKE_LOCK', undefined)
  }
})

it('keeps bookmarks of a response across restarts, without storing its text', { timeout: 20_000 }, async () => {
  const state = new Memory()
  const { chat, a, records, attach, latest } = setup(state)
  const marks = () => state.get<Record<string, { marks: string[] }>>('agentAccounts.chat.bookmarks') ?? {}
  const shown = () => {
    const items = new Map<string, { kind: string; bookmark?: boolean }>()
    for (const [m] of host.view.webview.postMessage.mock.calls) for (const patch of m.patches ?? []) {
      if (patch.tab === latest().route) for (const item of patch.items) items.set(item.id, item)
    }
    return [...items].filter(([, item]) => item.bookmark).map(([id]) => id)
  }
  try {
    await chat.open(a.id)
    await vi.waitFor(() => expect(records()).toHaveLength(1), { timeout: 5000 })
    const receive = attach()
    await vi.waitFor(() => expect(latest().status).toBe('idle'))
    // The fake CLI replays the same history each time it loads a session.
    receive({ type: 'restart', tab: latest().route })
    const first = latest().route
    await vi.waitFor(() => { expect(latest().route).not.toBe(first); expect(latest().status).toBe('idle') }, { timeout: 5000 })
    const c = [...(chat as unknown as { entries: Map<string, { current: { session: Session } }> }).entries.values()][0]
    receive({ type: 'prompt', tab: latest().route, text: 'hello' })
    await vi.waitFor(() => expect(c.current.session.model.items.some(i => i.kind === 'assistant' && !i.streaming)).toBe(true))
    await vi.waitFor(() => expect(latest().status).toBe('idle'))
    const id = c.current.session.model.items.findIndex(i => i.kind === 'assistant')
    receive({ type: 'bookmark', tab: latest().route, id: String(id), on: true })
    await vi.waitFor(() => expect(shown()).toEqual([String(id)]))
    expect(Object.values(marks())).toEqual([expect.objectContaining({ marks: [expect.stringMatching(/^[a-f0-9]{32}$/)] })])
    receive({ type: 'bookmark', tab: latest().route, id: '0', on: true })
    receive({ type: 'bookmark', tab: latest().route, id: String(id), on: false })
    expect(marks()).toEqual({})
    receive({ type: 'bookmark', tab: latest().route, id: String(id), on: true })
    receive({ type: 'expand', tab: latest().route })
    expect(host.commands.executeCommand).toHaveBeenCalledWith('workbench.action.toggleMaximizedAuxiliaryBar')
    await chat.closeAccount(a.id)
    expect(marks()).toEqual({})
  } finally { await chat.dispose() }
})

it('forks before a message into a new tab, and rewinds files only after the user has seen them', { timeout: 20_000 }, async () => {
  const rewind = vi.fn<NonNullable<LaunchSpec['rewind']>>(async () => [home + '/a.txt', '/other/b.txt'])
  host.spec = { cursors: true, rewind, env: { CLAUDE_CODE_EXECUTABLE: 'claude' }, observe: (event, sink) => {
    if (event.type === 'notification' && event.method === '_claude/sdkMessage') sink.received((event.params as { message: { command_uuid: string } }).message.command_uuid)
  } }
  const { chat, a, records, attach } = setup()
  const sent = (type: string) => host.view.webview.postMessage.mock.calls.map(([m]) => m).filter(m => m.type === type)
  const tabs = () => host.view.webview.postMessage.mock.calls.filter(([m]) => m.tabs).at(-1)![0].tabs as Tab[]
  const parts = () => [...(chat as unknown as { entries: Map<string, { current: { session: Session } }> }).entries.values()].map(c => c.current.session)
  try {
    await chat.open(a.id)
    const receive = attach()
    await vi.waitFor(() => expect(tabs()[0].status).toBe('idle'), { timeout: 5000 })
    const tab = tabs()[0].route!
    for (const text of ['ui-header', 'ui-markdown']) {
      receive({ type: 'prompt', tab, text })
      await vi.waitFor(() => expect(parts()[0].model.items.some(i => i.kind === 'user' && i.text === text)).toBe(true))
      await vi.waitFor(() => expect(parts()[0].status).toBe('idle'))
    }
    const { items } = parts()[0].model
    const [first, second] = items.filter(i => i.kind === 'user')
    expect(first).toMatchObject({ fork: true, rewind: true })
    expect(second).toMatchObject({ fork: true, rewind: true })

    // Without a confirmation, nothing changes.
    receive({ type: 'rewind', tab, id: first.id, fork: true })
    await vi.waitFor(() => expect(host.window.showWarningMessage).toHaveBeenLastCalledWith(expect.any(String),
      { modal: true, detail: expect.stringMatching(/^a\.txt\n\/other\/b\.txt\n\n/) }, 'Rewind code'))
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(rewind.mock.calls.map(call => call[3])).toEqual([false])
    expect(parts()).toHaveLength(1)

    host.window.showWarningMessage.mockResolvedValueOnce('Rewind code')
    receive({ type: 'rewind', tab, id: second.id, fork: true })
    await vi.waitFor(() => expect(parts()).toHaveLength(2))
    expect(rewind).toHaveBeenLastCalledWith(parts()[0].sessionId, '00000000-0000-4000-8000-000000000002', home, true)
    expect(items.at(-1)).toMatchObject({ kind: 'notice', text: expect.stringContaining('a.txt') })
    await vi.waitFor(() => expect(tabs()[1]?.status).toBe('idle'), { timeout: 5000 })
    expect(sent('draft').at(-1)).toMatchObject({ tab: tabs()[1].id, text: 'ui-markdown' })
    // The copy has its own session, with the earlier messages.
    expect(new Set(records()!.map(r => r.sessionId)).size).toBe(2)
    expect(parts()[1].model.items.some(i => i.kind === 'user')).toBe(true)

    // The first message has nothing before it.
    receive({ type: 'select', tab: tabs()[0].id })
    receive({ type: 'fork', tab, id: first.id })
    await vi.waitFor(() => expect(parts()).toHaveLength(3))
    await vi.waitFor(() => expect(tabs()[2]?.status).toBe('idle'), { timeout: 5000 })
    expect(parts()[2].model.items.filter(i => i.kind === 'user')).toEqual([])
    expect(sent('draft').at(-1)).toMatchObject({ tab: tabs()[2].id, text: 'ui-header' })

    // A running turn could still write files.
    receive({ type: 'select', tab: tabs()[0].id })
    receive({ type: 'prompt', tab, text: 'wait' })
    await vi.waitFor(() => expect(tabs()[0].status).toBe('running'))
    const calls = rewind.mock.calls.length
    receive({ type: 'rewind', tab, id: first.id, fork: false })
    await vi.waitFor(() => expect(host.window.showWarningMessage).toHaveBeenLastCalledWith(expect.stringContaining('Wait until')))
    expect(rewind).toHaveBeenCalledTimes(calls)
  } finally {
    host.spec = {}
    await chat.dispose()
  }
})
