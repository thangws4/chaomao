import { resolve } from 'node:path'
import type { ExtensionContext, WebviewPanel } from 'vscode'
import { expect, it, vi } from 'vitest'
import { ChatPanel } from '../../src/chat/panel'
import { createProviders } from '../../src/providers'
import { account, home, Memory } from './helpers'

const host = vi.hoisted(() => {
  const subscription = () => ({ dispose() {} })
  const view = {
    webview: { asWebviewUri: String, onDidReceiveMessage: vi.fn<(listener: (message: unknown) => void) => ReturnType<typeof subscription>>(subscription), postMessage: vi.fn() },
    reveal: vi.fn(), onDidDispose: vi.fn(), onDidChangeViewState: subscription
  }
  return {
    view, Uri: { joinPath: () => 'resource' }, ViewColumn: { Beside: 2 }, l10n: { t: (s: string) => s },
    window: {
      showWarningMessage: vi.fn(), createWebviewPanel: () => view, registerWebviewPanelSerializer: subscription,
      visibleTextEditors: [], onDidChangeActiveTextEditor: subscription, onDidChangeTextEditorSelection: subscription
    },
    workspace: {
      isTrusted: true, workspaceFolders: [] as { uri: { fsPath: string; scheme: string } }[],
      registerTextDocumentContentProvider: subscription, onDidCloseTextDocument: subscription,
      onDidChangeConfiguration: subscription
    }
  }
})
vi.mock('vscode', () => host)
vi.mock('../../src/chat/agents', async importOriginal => ({
  ...await importOriginal<typeof import('../../src/chat/agents')>(),
  launchSpec: async () => ({ file: process.execPath, args: [resolve('test/fakes/acpAgent.mjs')], mode: 'default', env: {} })
}))

function setup() {
  host.workspace.workspaceFolders = [{ uri: { fsPath: home, scheme: 'file' } }]
  const a = account()
  const state = new Memory()
  const context = { workspaceState: state, subscriptions: [] } as unknown as ExtensionContext
  const providers = createProviders(vi.fn(), vi.fn(), () => false,
    { isolatedAccounts: () => false, linkHomeEntries: () => [] }, () => false)
  const panel = new ChatPanel(context, () => [a], providers, vi.fn(), vi.fn(), () => ({}), vi.fn())
  const records = () => state.get<{ id: string }[]>('agentAccounts.chat.v1')
  return { panel, a, records }
}

it('chặn mở chat kể cả khi có tài khoản và thư mục nhưng workspace chưa tin cậy', async () => {
  const { panel, a } = setup()
  host.workspace.isTrusted = false
  try {
    expect(await panel.open(a.id)).toBeUndefined()
    expect(host.window.showWarningMessage).toHaveBeenCalledWith(expect.stringContaining('tin cậy'))
  } finally {
    host.workspace.isTrusted = true
    await panel.dispose()
  }
})

it('giữ trạng thái khi đóng một trong hai tab bận, phát đúng một lần mỗi lượt kể cả hủy và lỗi', async () => {
  const { panel, a, records } = setup()
  const ended = vi.fn()
  panel.onTurnEnded(ended)
  const states: boolean[] = []
  panel.onActivity(() => states.push(panel.isRunning(a.id)))
  try {
    await panel.open(a.id)
    await panel.open(a.id)
    await vi.waitFor(() => expect(records()).toHaveLength(2), { timeout: 5000 })
    const [one, two] = records()!
    const receive = host.view.webview.onDidReceiveMessage.mock.calls.at(-1)![0]
    receive({ type: 'prompt', tab: one.id, text: 'wait' })
    receive({ type: 'prompt', tab: two.id, text: 'permission' })
    expect(panel.isRunning('other')).toBe(false)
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
  } finally { await panel.dispose() }
})

it.each([true, false])('chỉ xóa bản ghi khi người dùng đóng panel (đóng trực tiếp = %s)', async close => {
  const { panel, a, records } = setup()
  try {
    await panel.open(a.id)
    await vi.waitFor(() => expect(records()).toHaveLength(1), { timeout: 5000 })
    const disposed: WebviewPanel['dispose'] = host.view.onDidDispose.mock.calls.at(-1)![0]
    if (!close) await panel.dispose()
    disposed()
    expect(records()).toHaveLength(close ? 0 : 1)
  } finally { await panel.dispose() }
})
