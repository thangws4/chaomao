import { randomUUID } from 'node:crypto'
import { ChatState, source } from '../../webview/chat/state'
import { owner } from '../../src/chat/tabs'
import type { Team } from '../../src/chat/proposals'
import type { LaunchSpec } from '../../src/chat/agents'
import type { Account } from '../../src/core/types'
import type { Tab } from '../../src/chat/protocol'
import { Diffs } from '../../src/chat/ui/diff'
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { ExtensionContext, WebviewPanel, WebviewView } from 'vscode'
import { expect, it, vi } from 'vitest'
import { ChatUi } from '../../src/chat/ui'
import { ChatView } from '../../src/chat/view'
import { Session } from '../../src/chat/session'
import { createProviders } from '../../src/providers'
import { account, home, Memory, stored } from './helpers'

const host = vi.hoisted(() => {
  const subscription = () => ({ dispose() {} })
  const view = {
    webview: { html: '', asWebviewUri: String, onDidReceiveMessage: vi.fn<(listener: (message: unknown) => void) => ReturnType<typeof subscription>>(subscription), postMessage: vi.fn() },
    visible: true, onDidDispose: vi.fn(), onDidChangeVisibility: vi.fn<(listener: () => void) => ReturnType<typeof subscription>>(subscription)
  }
  return {
    /** Added to each launch. */
    spec: {} as Partial<LaunchSpec>,
    view, EventEmitter: class { dispose() {} }, Uri: { joinPath: () => 'resource', file: (path: string) => ({ fsPath: path }) }, commands: { executeCommand: vi.fn() }, l10n: { t: (s: string) => s },
    ViewColumn: { Beside: -2, One: 1 }, RelativePattern: class {}, Range: class {},
    window: { createWebviewPanel: vi.fn(), showQuickPick: vi.fn(), showInputBox: vi.fn(), showOpenDialog: vi.fn<() => Promise<{ fsPath: string }[] | undefined>>(async () => undefined), showWarningMessage: vi.fn(), showInformationMessage: vi.fn<(message: string, ...items: string[]) => Promise<string | undefined>>(async () => undefined),
      state: { focused: true }, tabGroups: { onDidChangeTabs: subscription }, onDidChangeWindowState: subscription,
      onDidStartTerminalShellExecution: subscription, onDidEndTerminalShellExecution: subscription, onDidCloseTerminal: subscription },
    workspace: {
      findFiles: vi.fn<() => Promise<{ fsPath: string }[]>>(),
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

function fakePanel() {
  const subscription = () => ({ dispose() {} })
  const webview = { html: '', asWebviewUri: String, postMessage: vi.fn(),
    onDidReceiveMessage: vi.fn<(receive: (m: unknown) => void) => ReturnType<typeof subscription>>(subscription) }
  const onDidDispose = vi.fn()
  const panel = { webview, active: true, visible: true, viewColumn: 2, reveal: vi.fn(), onDidDispose,
    dispose: vi.fn(() => onDidDispose.mock.calls.at(-1)?.[0]()), onDidChangeViewState: vi.fn<(listener: () => void) => ReturnType<typeof subscription>>(subscription) }
  host.window.createWebviewPanel.mockReset().mockReturnValue(panel)
  return panel
}

it('chuyển chat đang chạy giữ phiên, hàng đợi và nháp, đóng tab trả về thanh bên mà không lấy focus', async () => {
  const { chat, attach, a, latest } = setup()
  const start = vi.spyOn(Session.prototype, 'start').mockImplementation(function (this: Session) {
    this.status = 'running'
    this.sessionId = 'private-acp-session'
  })
  const panel = fakePanel()
  const { view, commands } = host
  const post = panel.webview.postMessage
  try {
    const side = attach()
    await chat.open(a.id)
    await vi.waitFor(() => expect(latest()?.status).toBe('running'))
    const tab = latest().id
    side({ type: 'enqueue', tab, text: 'later' })
    await vi.waitFor(() => expect(latest().queue?.[0].text).toBe('later'))
    const state = new ChatState()
    state.receive({ type: 'patch', tabs: [latest()], active: tab, patches: [] })
    const input = state.sessions.get(tab)!
    input.attachments = [{ type: 'file', path: 'src/a.ts' }]
    state.sync(side)
    input.text = 'draft'
    state.sync(side)
    side({ type: 'place', tab, where: 'editor' })
    expect(host.window.createWebviewPanel).toHaveBeenCalledWith('agentAccounts.chatPanel', 'Agent Chat', -2,
      expect.objectContaining({ retainContextWhenHidden: true, enableScripts: true, localResourceRoots: ['resource'] }))
    expect(view.webview.html).toContain('Move chat here')
    expect(view.webview.html).not.toContain('chat.js')
    view.webview.postMessage.mockClear()
    commands.executeCommand.mockClear()
    const receive = panel.webview.onDidReceiveMessage.mock.calls[0][0]
    receive({ type: 'ready' })
    expect(post).toHaveBeenCalledWith(expect.objectContaining({ type: 'snapshot', active: tab,
      tabs: [expect.objectContaining({ queue: [{ id: expect.any(String), text: 'later' }] })] }))
    expect(post).toHaveBeenCalledWith(expect.objectContaining({ type: 'draft', tab, text: 'draft', attachments: input.attachments }))
    expect(post).toHaveBeenCalledWith(expect.objectContaining({ type: 'settings', where: 'editor' }))
    expect(JSON.stringify(post.mock.calls)).not.toContain('private-acp-session')
    side({ type: 'close', tab })
    side({ type: 'focus', focused: true })
    expect(commands.executeCommand).not.toHaveBeenCalled()
    receive({ type: 'focus', focused: true })
    expect(commands.executeCommand).toHaveBeenCalledWith('setContext', 'agentAccounts.chatFocused', true)
    receive({ type: 'expand', tab })
    expect(commands.executeCommand).not.toHaveBeenCalledWith('workbench.action.toggleMaximizedAuxiliaryBar')
    await chat.place('window')
    await chat.place('window')
    expect(host.window.createWebviewPanel).toHaveBeenCalledOnce()
    expect(panel.reveal).toHaveBeenCalled()
    expect(commands.executeCommand.mock.calls.filter(([id]) => id === 'workbench.action.moveEditorToNewWindow')).toHaveLength(1)
    expect(post).toHaveBeenCalledWith(expect.objectContaining({ type: 'settings', where: 'window' }))
    await chat.place('editor')
    expect(panel.reveal).toHaveBeenLastCalledWith(host.ViewColumn.One)
    const session = start.mock.instances[0] as Session
    session.status = 'permission'
    panel.visible = false
    panel.onDidChangeViewState.mock.calls[0][0]()
    await vi.waitFor(() => expect((view as unknown as WebviewView).badge?.value).toBe(1))
    receive({ type: 'compose', tab, text: 'changed', remind: false })
    expect(view.webview.postMessage).not.toHaveBeenCalled()
    panel.dispose()
    post.mockClear()
    receive({ type: 'close', tab })
    side({ type: 'close', tab })
    view.webview.onDidReceiveMessage.mock.calls.at(-1)![0]({ type: 'ready' })
    expect(latest().queue?.[0].text).toBe('later')
    expect((view as unknown as WebviewView).badge).toBeUndefined()
    expect(view.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'draft', tab, text: 'changed' }))
    expect(view.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'settings', where: 'side' }))
    expect(commands.executeCommand).not.toHaveBeenCalledWith('agentAccounts.chatView.focus')
    expect(post).not.toHaveBeenCalled()
    expect(chat.isRunning(a.id)).toBe(true)
    expect(start).toHaveBeenCalledOnce()
  } finally { start.mockRestore(); await chat.dispose() }
})

it('khôi phục cửa sổ, theo dõi trạng thái và chỉ cho nút của thanh bên chuyển chat về', async () => {
  const { chat, attach } = setup()
  const panel = fakePanel()
  try {
    await chat.deserializeWebviewPanel(panel as unknown as WebviewPanel, { where: 'window' })
    const receive = panel.webview.onDidReceiveMessage.mock.calls[0][0]
    receive({ type: 'ready' })
    expect(panel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'settings', where: 'window' }))
    const move = attach()
    const tab = /tab: '([^']+)'/.exec(host.view.webview.html)![1]
    move({ type: 'place', tab: randomUUID(), where: 'side' })
    expect(panel.dispose).not.toHaveBeenCalled()
    panel.visible = false
    panel.onDidChangeViewState.mock.calls[0][0]()
    expect(host.commands.executeCommand).toHaveBeenCalledWith('setContext', 'agentAccounts.chatVisible', false)
    await chat.resume()
    expect(panel.reveal).toHaveBeenCalledWith(panel.viewColumn)
    move({ type: 'place', tab, where: 'side' })
    expect(panel.dispose).toHaveBeenCalledOnce()
    expect(host.commands.executeCommand).toHaveBeenLastCalledWith('agentAccounts.chatView.focus')
  } finally { await chat.dispose() }
})

it('chặn mở chat kể cả khi có tài khoản và thư mục nhưng workspace chưa tin cậy', async () => {
  const { chat, a } = setup()
  const panel = fakePanel()
  host.workspace.isTrusted = false
  try {
    await chat.place('editor')
    expect(host.window.createWebviewPanel).not.toHaveBeenCalled()
    await chat.deserializeWebviewPanel(panel as unknown as WebviewPanel, { where: 'window' })
    expect(panel.dispose).toHaveBeenCalledOnce()
    expect(panel.webview.html).toBe('')
    expect(panel.webview.postMessage).not.toHaveBeenCalled()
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
    expect(stored(state.data.get('agentAccounts.chat.v1'))).not.toContain('private')
  } finally { await chat.dispose(); start.mockRestore(); diff.mockRestore() }
})

it('giữ nháp, bỏ chuyển giao khi đổi đích và định tuyến patch muộn cùng số thứ tự', () => {
  const state = new ChatState()
  const [tab, b] = [randomUUID(), randomUUID()]
  const patch = (route: string, target: string, text: string) => {
    const segments = (route === b ? [tab, b] : [tab]).map(id => ({ id, label: 'agent' }))
    state.receive({ type: 'patch', tabs: [{ id: tab, route, segments, status: 'idle', header: {} } as Tab], active: tab,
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
    await wait(() => expect(main.model.items.some(i => i.kind === 'user' && i.text.includes('BEGIN TASK ' + second.id))).toBe(true))
    expect(team.read(second.id)).toContain('Outcome: completed')
    expect(team.read('unknown')).toEqual({ error: 'Unknown task.' })
    expect(main.model.items.filter(i => i.kind === 'user')).toHaveLength(1)
    // The choice also applies to the next conversation.
    await chat.open(a.id)
    const tabs = () => host.view.webview.postMessage.mock.calls.filter(([m]) => m.tabs).at(-1)?.[0].tabs as Tab[]
    await wait(() => expect(tabs()).toHaveLength(2))
    expect(tabs()[1].report).toBe(true)
  } finally { start.mockRestore(); await chat.dispose() }
}, 60_000)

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
}, 60_000)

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
    await wait(() => expect(latest().queue?.[0].text).toBe('ui-header'))
    receive({ type: 'unqueue', tab, id: latest().queue![0].id, now: false })
    expect(drafts()).toEqual(['ui-header'])
    receive({ type: 'enqueue', tab, text: 'again' })
    await wait(() => expect(latest().queue?.[0].text).toBe('again'))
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

it('opens the same conversation again with the browser, once, and adds the files that the user picks', { timeout: 20_000 }, async () => {
  const log = join(home, 'meta.log')
  host.spec = { env: { FAKE_META: log }, meta: { plain: true }, browserMeta: { browser: true } }
  const { chat, a, records, attach, latest } = setup()
  const opened = () => readFileSync(log, 'utf8').trim().split('\n').map(line => JSON.parse(line) as unknown[])
  try {
    await chat.open(a.id)
    await vi.waitFor(() => expect(records()).toHaveLength(1), { timeout: 5000 })
    const receive = attach()
    await vi.waitFor(() => expect(latest().status).toBe('idle'))
    const { route } = latest(), { sessionId } = records()![0]
    receive({ type: 'prompt', tab: route, text: 'Fix the cart' })
    await vi.waitFor(() => expect(latest()).toMatchObject({ status: 'idle', title: 'Fix the cart' }))
    receive({ type: 'browse', tab: route })
    await vi.waitFor(() => {
      expect(latest().route).not.toBe(route)
      expect(latest().status).toBe('idle')
    }, { timeout: 5000 })
    receive({ type: 'browse', tab: latest().route })
    expect(latest().status).toBe('idle')
    expect(opened()).toEqual([['session/new', null, { plain: true }], ['session/load', sessionId, { browser: true }]])

    const { id, route: next } = latest()
    const outside = mkdtempSync(join(tmpdir(), 'picked-'))
    writeFileSync(join(outside, 'note.txt'), 'x')
    writeFileSync(join(home, 'inside.txt'), 'x')
    host.window.showOpenDialog.mockResolvedValueOnce([{ fsPath: join(outside, 'note.txt') }, { fsPath: join(home, 'inside.txt') }])
    host.view.webview.postMessage.mockClear()
    receive({ type: 'attach', tab: next })
    const drafts = () => host.view.webview.postMessage.mock.calls.flatMap(([m]) => m.type === 'draft' ? [m] : [])
    await vi.waitFor(() => expect(drafts()).toHaveLength(1))
    // The chat gets a key for the file outside the project, never its folder.
    expect(drafts()[0]).toEqual({ type: 'draft', tab: id, text: '', attachments: [
      { type: 'file', path: 'note.txt', key: expect.any(String) }, { type: 'file', path: 'inside.txt' }] })

    // The user picked the file, so a click on it in the sent message opens it without a question.
    const [{ key }] = drafts()[0].attachments, note = realpathSync.native(join(outside, 'note.txt'))
    const files = () => host.commands.executeCommand.mock.calls.flatMap(([name, uri]) => name === 'vscode.open' ? [uri.fsPath] : [])
    receive({ type: 'prompt', tab: next, text: 'read @note.txt', attachments: drafts()[0].attachments })
    const sent = () => host.view.webview.postMessage.mock.calls.flatMap(([m]) => m.patches ?? []).flatMap(p => p.items).find(i => i.text === 'read @note.txt')
    await vi.waitFor(() => expect(sent()?.attachments).toEqual([{ type: 'file', name: 'note.txt', key }, { type: 'file', name: 'inside.txt' }]))
    receive({ type: 'openAttachment', tab: next, key })
    await vi.waitFor(() => expect(files()).toEqual([note]))
    host.window.showWarningMessage.mockClear()
    receive({ type: 'openAttachment', tab: next, key: randomUUID() })
    await vi.waitFor(() => expect(host.window.showWarningMessage).toHaveBeenCalledTimes(1))
    expect(files()).toEqual([note])

    // An agent wrote this link, so the user decides, once for each file.
    const link = { type: 'link', tab: next, value: '"' + note + '":1' }
    host.window.showWarningMessage.mockClear()
    receive(link)
    await vi.waitFor(() => expect(host.window.showWarningMessage).toHaveBeenCalledWith(expect.any(String), { modal: true, detail: note }, 'Open'))
    host.window.showWarningMessage.mockResolvedValueOnce('Open')
    receive(link)
    await vi.waitFor(() => expect(files()).toEqual([note, note]))
    receive(link)
    await vi.waitFor(() => expect(files()).toEqual([note, note, note]))
    expect(host.window.showWarningMessage).toHaveBeenCalledTimes(2)
    rmSync(outside, { recursive: true })
  } finally {
    host.spec = {}
    await chat.dispose()
  }
})

it.each([{ archived: true }, { worker: 'Task' }])('ẩn lệnh xóa cho phần chưa nạp của hội thoại %j', async extra => {
  const state = new Memory(), tab = randomUUID()
  const record = { owner: owner(account()), cwd: home, group: tab }
  await state.update('agentAccounts.chat.v1', { active: tab, tabs: [
    { ...record, id: randomUUID(), sessionId: 'fake-8', ...extra }, { ...record, id: tab, sessionId: 'fake-9' }
  ] })
  const { chat, attach, latest } = setup(state)
  host.spec = { env: { FAKE_HISTORY: 'fake-8' } }
  try {
    const receive = attach()
    await vi.waitFor(() => expect(latest()?.status).toBe('idle'), { timeout: 5000 })
    receive({ type: 'history', tab })
    const list = () => host.view.webview.postMessage.mock.calls.find(([m]) => m.type === 'history' && m.tab === tab)?.[0].entries
    await vi.waitFor(() => expect(list()?.[1].open).toBe(true))
    receive({ type: 'manage', tab, id: list()[1].id })
    expect(host.window.showQuickPick.mock.calls.at(-1)![0]).toEqual(['Rename…', 'Move to group…', 'Mark as unread', 'Archive'])
  } finally { host.spec = {}; await chat.dispose() }
})

it('không xóa phiên đang mở kể cả khi mở trong lúc chờ xác nhận', async () => {
  const { chat, a, attach, latest } = setup()
  const { showQuickPick, showWarningMessage } = host.window
  const remove = vi.spyOn(Session.prototype, 'remove')
  host.spec = { env: { FAKE_HISTORY: 'fake-8' } }
  try {
    const receive = attach()
    await chat.open(a.id)
    await vi.waitFor(() => expect(latest()?.status).toBe('idle'), { timeout: 5000 })
    const tab = latest().route!
    const entries = () => host.view.webview.postMessage.mock.calls.find(([m]) => m.type === 'history' && m.tab === tab)?.[0].entries
    receive({ type: 'history', tab })
    await vi.waitFor(() => expect(entries()).toHaveLength(2))
    const [current, past] = entries()
    chat['marks'].set(a, 'fake-8', { unread: true, group: 'Work' })
    expect(JSON.stringify(entries())).not.toContain('fake-')
    receive({ type: 'manage', tab, id: current.id })
    expect(showQuickPick.mock.calls.at(-1)![0]).not.toContain('Delete…')
    showQuickPick.mockResolvedValueOnce('Delete…')
    showWarningMessage.mockImplementationOnce(async () => {
      receive({ type: 'load', tab, id: past.id })
      return 'Delete'
    })
    receive({ type: 'manage', tab, id: past.id })
    await vi.waitFor(() => expect(chat['entries'].size).toBe(2))
    expect(showWarningMessage).toHaveBeenCalledWith(expect.stringContaining('cannot be undone'), { modal: true }, 'Delete')
    await vi.waitFor(() => expect(chat['marks'].get(a, 'fake-8')).toEqual({ group: 'Work' }))
    expect(remove).not.toHaveBeenCalled()
    receive({ type: 'select', tab })
    receive({ type: 'manage', tab, id: past.id })
    expect(showQuickPick.mock.calls.at(-1)![0]).not.toContain('Delete…')
  } finally { host.spec = {}; remove.mockRestore(); await chat.dispose() }
})

it('làm mới lịch sử sau mỗi thay đổi và chỉ bỏ dấu khi CLI xóa thành công', async () => {
  const state = new Memory()
  const { chat, a, attach, latest } = setup(state)
  const { showQuickPick, showWarningMessage, showInputBox } = host.window
  host.spec = { env: { FAKE_HISTORY: 'fake-8' } }
  try {
    const receive = attach()
    await chat.open(a.id)
    await vi.waitFor(() => expect(latest()?.status).toBe('idle'), { timeout: 5000 })
    const tab = latest().route!
    const lists = () => host.view.webview.postMessage.mock.calls.filter(([m]) => m.type === 'history' && m.tab === tab)
    const entries = () => lists().at(-1)![0].entries
    receive({ type: 'history', tab })
    await vi.waitFor(() => expect(entries()).toHaveLength(2))
    const manage = (action: string) => {
      showQuickPick.mockResolvedValueOnce(action)
      receive({ type: 'manage', tab, id: entries()[1].id })
    }
    showInputBox.mockResolvedValueOnce('New')
    manage('Rename…')
    await vi.waitFor(() => expect(entries()[1].title).toBe('New'))
    showInputBox.mockResolvedValueOnce('Work')
    manage('Move to group…')
    await vi.waitFor(() => expect(entries()[1].group).toBe('Work'))
    manage('Mark as unread')
    await vi.waitFor(() => expect(entries()[1].unread).toBe(true))
    manage('Archive')
    await vi.waitFor(() => expect(entries()[1].archived).toBe(true))
    const session = chat['entries'].get(tab)!.current!.session
    vi.spyOn(session, 'remove').mockRejectedValueOnce(Error('CLI'))
    showWarningMessage.mockClear().mockResolvedValueOnce('Delete')
    manage('Delete…')
    await vi.waitFor(() => expect(showWarningMessage).toHaveBeenCalledTimes(2))
    expect(lists()).toHaveLength(5)
    expect(chat['marks'].get(a, 'fake-8')).toEqual({ archived: true, group: 'Work', unread: true })
    showWarningMessage.mockResolvedValueOnce('Delete')
    manage('Delete…')
    await vi.waitFor(() => expect(entries()).toHaveLength(1))
    expect(state.get('agentAccounts.chat.sessions.v1')).toEqual({})
  } finally { host.spec = {}; await chat.dispose() }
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

it('lists found files in the same order each time, the shortest path first', async () => {
  const names = ['sample.txt', 'b/sample.ts', 'sample chart.png', 'a/sample.ts'], orders: string[][] = []
  for (const found of [names, [...names].reverse()]) {
    host.workspace.findFiles.mockResolvedValueOnce(found.map(name => ({ fsPath: join(home, name) })))
    const ui = new ChatUi(m => { if (m.type === 'files') orders.push(m.files.map(f => f.path)) })
    await ui.receive({ type: 'files', tab: 'a', query: 'sam' }, { cwd: home, lifetime: new AbortController() } as unknown as Session)
  }
  expect(orders).toEqual(Array(2).fill(['sample.txt', 'a/sample.ts', 'b/sample.ts', 'sample chart.png']))
})
