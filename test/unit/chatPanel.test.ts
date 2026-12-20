import { resolve } from 'node:path'
import type { ExtensionContext, WebviewPanel } from 'vscode'
import { expect, it, vi } from 'vitest'
import { ChatPanel } from '../../src/chat/panel'
import { createProviders } from '../../src/providers'
import { account, home, Memory } from './helpers'

const host = vi.hoisted(() => {
  const subscription = () => ({ dispose() {} })
  const view = {
    webview: { asWebviewUri: String, onDidReceiveMessage: vi.fn(subscription), postMessage: vi.fn() },
    onDidDispose: vi.fn(), onDidChangeViewState: subscription
  }
  return {
    view, Uri: { joinPath: () => 'resource' }, ViewColumn: { Beside: 2 }, l10n: { t: (s: string) => s },
    window: {
      createWebviewPanel: () => view, registerWebviewPanelSerializer: subscription,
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

it.each([true, false])('chỉ xóa bản ghi khi người dùng đóng panel (đóng trực tiếp = %s)', async close => {
  host.workspace.workspaceFolders = [{ uri: { fsPath: home, scheme: 'file' } }]
  const a = account()
  const state = new Memory()
  const context = { workspaceState: state, subscriptions: [] } as unknown as ExtensionContext
  const providers = createProviders(vi.fn(), vi.fn(), () => false,
    { isolatedAccounts: () => false, linkHomeEntries: () => [] }, () => false)
  const panel = new ChatPanel(context, () => [a], providers, vi.fn(), vi.fn(), () => ({}), vi.fn())
  const records = () => state.get<unknown[]>('agentAccounts.chat.v1')
  try {
    await panel.open(a.id)
    await vi.waitFor(() => expect(records()).toHaveLength(1), { timeout: 5000 })
    const disposed: WebviewPanel['dispose'] = host.view.onDidDispose.mock.calls.at(-1)![0]
    if (!close) await panel.dispose()
    disposed()
    expect(records()).toHaveLength(close ? 0 : 1)
  } finally { await panel.dispose() }
})
