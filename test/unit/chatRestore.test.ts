import { randomUUID } from 'node:crypto'
import type { Memento, WebviewPanel, WebviewPanelSerializer } from 'vscode'
import { expect, it, vi } from 'vitest'
import { Serializer, owner } from '../../src/chat/serializer'
import { account, home, Memory } from './helpers'

const host = vi.hoisted(() => ({
  window: { registerWebviewPanelSerializer: vi.fn() },
  workspace: { isTrusted: true, workspaceFolders: [] as { uri: { fsPath: string; scheme: string } }[] }
}))
vi.mock('vscode', () => host)

it('khôi phục chỉ dùng bản ghi phía host còn đúng tài khoản và workspace, loại trùng', async () => {
  host.workspace.workspaceFolders = [{ uri: { fsPath: home, scheme: 'file' } }]
  const a = account()
  const saved = { id: randomUUID(), owner: owner(a), cwd: home, sessionId: 'fake-1' }
  const elsewhere = { ...saved, id: randomUUID(), cwd: home + '-outside' }
  const wrong = { ...saved, id: randomUUID(), owner: owner({ ...a, provider: 'codex' }) }
  const serializer = new Serializer(new Memory() as unknown as Memento)
  serializer.save([elsewhere, wrong, saved, saved])
  const restore = vi.fn()
  serializer.register(() => [a], restore)
  const handler: WebviewPanelSerializer = host.window.registerWebviewPanelSerializer.mock.calls[0][1]
  const view = { dispose: vi.fn() } as unknown as WebviewPanel
  const state = { tabs: [wrong.id, saved.id, elsewhere.id], active: wrong.id, sessionId: 'forged' }
  await handler.deserializeWebviewPanel(view, state)
  expect(restore).toHaveBeenCalledWith(view, [{ ...saved, account: a }], saved.id)
  host.workspace.isTrusted = false
  await handler.deserializeWebviewPanel(view, state)
  expect(restore).toHaveBeenCalledOnce()
  expect(view.dispose).toHaveBeenCalledOnce()
})
