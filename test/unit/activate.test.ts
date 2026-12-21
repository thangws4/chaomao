import type { ExtensionContext } from 'vscode'
import { expect, it, vi } from 'vitest'
import { activate } from '../../src/extension'
import { Memory } from './helpers'

const host = vi.hoisted(() => {
  const disposable = { dispose() {} }
  return {
    commands: { registerCommand: vi.fn(() => disposable) },
    window: {
      createOutputChannel: () => disposable,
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
  expect(host.window.showErrorMessage).toHaveBeenCalledWith(
    expect.stringContaining(problem === 'future' ? 'phiên bản' : 'homeRoot'), 'Mở cài đặt')
  expect(host.window.registerWebviewViewProvider).toHaveBeenCalledTimes(2)
  expect(host.window.registerWebviewViewProvider).toHaveBeenCalledWith('agentAccounts.chatView', expect.anything(),
    { webviewOptions: { retainContextWhenHidden: true } })
  for (const name of ['remove', 'refresh', 'addAccount', 'openTerminal']) {
    expect(host.commands.registerCommand).toHaveBeenCalledWith('agentAccounts.' + name, expect.any(Function))
  }
  expect(write).not.toHaveBeenCalled()
})
