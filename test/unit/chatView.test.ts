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
    view, Uri: { joinPath: () => 'resource' }, commands: { executeCommand: vi.fn() }, l10n: { t: (s: string) => s },
    window: {
      showWarningMessage: vi.fn(),
      visibleTextEditors: [], onDidChangeActiveTextEditor: subscription, onDidChangeTextEditorSelection: subscription
    },
    workspace: {
      isTrusted: true, workspaceFolders: [] as { uri: { fsPath: string; scheme: string } }[],
      registerTextDocumentContentProvider: subscription, onDidCloseTextDocument: subscription,
      onDidChangeConfiguration: subscription, getConfiguration: () => ({ get: (_: string, value: boolean) => value })
    }
  }
})
vi.mock('vscode', () => host)
vi.mock('../../src/chat/agents', async importOriginal => ({
  ...await importOriginal<typeof import('../../src/chat/agents')>(),
  launchSpec: async () => ({ file: process.execPath, args: [resolve('test/fakes/acpAgent.mjs')], mode: 'default', env: {} })
}))

function setup(state = new Memory()) {
  host.workspace.workspaceFolders = [{ uri: { fsPath: home, scheme: 'file' } }]
  const a = account()
  const context = { workspaceState: state, subscriptions: [] } as unknown as ExtensionContext
  const providers = createProviders(vi.fn(), vi.fn(), () => false,
    { isolatedAccounts: () => false, linkHomeEntries: () => [] }, () => false)
  const chat = new ChatView(context, () => [a], providers, vi.fn(), vi.fn(), () => ({}), vi.fn())
  const records = () => state.get<{ tabs: { id: string; sessionId: string }[] }>('agentAccounts.chat.v1')?.tabs
  function attach() {
    chat.resolveWebviewView(host.view as unknown as WebviewView)
    const receive = host.view.webview.onDidReceiveMessage.mock.calls.at(-1)![0]
    receive({ type: 'ready' })
    return receive
  }
  return { chat, a, records, attach }
}

it('chặn mở chat kể cả khi có tài khoản và thư mục nhưng workspace chưa tin cậy', async () => {
  const { chat, a } = setup()
  host.workspace.isTrusted = false
  try {
    expect(await chat.open(a.id)).toBeUndefined()
    expect(host.window.showWarningMessage).toHaveBeenCalledWith(expect.stringContaining('tin cậy'))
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
