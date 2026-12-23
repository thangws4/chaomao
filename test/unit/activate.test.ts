import type { ExtensionContext } from 'vscode'
import { expect, it, vi } from 'vitest'
import { activate } from '../../src/extension'
import { Memory } from './helpers'

const host = vi.hoisted(() => {
  const disposable = { dispose() {} }
  class TabInputWebview {
    constructor(readonly viewType: string) {}
  }
  class TabInputCustom {
    constructor(readonly uri: { scheme: string }) {}
  }
  return {
    TabInputWebview, TabInputCustom,
    commands: { registerCommand: vi.fn(() => disposable) },
    window: {
      tabGroups: {
        all: [{ tabs: [{ input: new TabInputWebview('mainThreadWebview-agentAccounts.chat') }, { input: new TabInputCustom({ scheme: 'agent-accounts-image' }) }] },
          { tabs: [{ input: new TabInputCustom({ scheme: 'file' }) }, { input: new TabInputWebview('agentAccounts.chatView') },
            { input: new TabInputWebview('mainThreadWebview-agentAccounts.chatPanel') }, { input: { viewType: 'agentAccounts.chat' } }] }],
        close: vi.fn()
      },
      createOutputChannel: () => disposable,
      registerWebviewPanelSerializer: vi.fn(() => disposable),
      registerWebviewViewProvider: vi.fn(() => disposable),
      showErrorMessage: vi.fn(async () => undefined)
    },
    l10n: { t: (value: string) => value },
    workspace: { isTrusted: true, getConfiguration: vi.fn() }
  }
})
vi.mock('vscode', () => host)

it.each(['relative', 'future'])('activation hạn chế vẫn báo lỗi và đăng ký lệnh khi %s', async problem => {
  const globalState = new Memory()
  await globalState.update('agentAccounts.v1', { version: problem === 'future' ? 2 : 1, accounts: [] })
  const write = vi.spyOn(globalState, 'update')
  host.workspace.getConfiguration.mockReturnValue({ get: () => problem === 'relative' ? 'relative' : '~' })
  vi.clearAllMocks()
  await activate({ globalState, subscriptions: [] } as unknown as ExtensionContext)
  expect(host.window.tabGroups.close).toHaveBeenCalledExactlyOnceWith(host.window.tabGroups.all[0].tabs, true)
  expect(host.window.showErrorMessage).toHaveBeenCalledWith(
    expect.stringContaining(problem === 'future' ? 'unsupported version' : 'homeRoot'), 'Open settings')
  expect(host.window.registerWebviewPanelSerializer).toHaveBeenCalledWith('agentAccounts.chatPanel', expect.anything())
  expect(host.window.registerWebviewViewProvider).toHaveBeenCalledTimes(2)
  expect(host.window.registerWebviewViewProvider).toHaveBeenCalledWith('agentAccounts.chatView', expect.anything(),
    { webviewOptions: { retainContextWhenHidden: true } })
  for (const name of ['remove', 'refresh', 'addAccount', 'openTerminal']) {
    expect(host.commands.registerCommand).toHaveBeenCalledWith('agentAccounts.' + name, expect.any(Function))
  }
  expect(write).not.toHaveBeenCalled()
})
