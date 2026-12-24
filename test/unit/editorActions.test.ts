import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { editorActions, installCommand } from '../../src/chat/editorActions'
import type { ChatView } from '../../src/chat/view'
import { home } from './helpers'

const host = vi.hoisted(() => {
  const commands = new Map<string, (...args: unknown[]) => unknown>()
  let provider: { provideCodeActions(...args: unknown[]): { title: string; command: { command: string; arguments: unknown[] } }[] } | undefined
  return {
    run: (name: string, ...args: unknown[]) => commands.get('agentAccounts.chat.' + name)!(...args),
    actions: (...args: unknown[]) => provider!.provideCodeActions(...args), fix: true,
    commands: { registerCommand: (name: string, run: () => unknown) => { commands.set(name, run); return { dispose() {} } }, executeCommand: vi.fn() },
    languages: { registerCodeActionsProvider: (_: unknown, value: typeof provider) => { provider = value; return { dispose() {} } } },
    window: { showInformationMessage: vi.fn(async () => undefined), activeNotebookEditor: undefined as unknown },
    workspace: { isTrusted: true, getConfiguration: () => ({ get: () => host.fix }) },
    l10n: { t: (s: string, ...values: unknown[]) => s.replace(/\{(\d)\}/g, (_, i) => String(values[i])) },
    CodeAction: class { constructor(readonly title: string) {} }, CodeActionKind: { QuickFix: 'quickfix' }, NotebookRange: class {}, Range: class {},
    Uri: { file: (path: string) => ({ scheme: 'file', fsPath: path }) }
  }
})
vi.mock('vscode', () => host)

const prefill = vi.fn()
const chat = { prefill, activeName: 'Codex · work', folder: home } as unknown as ChatView
editorActions(chat)
const uri = host.Uri.file(join(home, 'a.ts'))
const range = (line: number) => ({ start: { line }, end: { line, character: 3 }, union: () => range(line) })

it('gợi ý sửa lỗi cho agent đang mở hoặc agent khác, và điền lỗi vào ô nhập', async () => {
  const diagnostics = [{ range: range(3), message: 'Type mismatch', source: 'ts', code: 2322 }]
  expect(host.actions({ uri }, undefined, { diagnostics: [] })).toEqual([])
  const actions = host.actions({ uri }, undefined, { diagnostics })
  expect(actions.map(a => a.title)).toEqual(['Fix with Codex · work', 'Fix with an agent…'])
  await host.run('fix', ...actions[1].command.arguments)
  expect(prefill).toHaveBeenLastCalledWith({ text: 'Fix this problem:\n- a.ts:4 Type mismatch (ts 2322)\n', places: [{ uri, range: expect.anything() }] }, true)
  host.fix = false
  expect(host.actions({ uri }, undefined, { diagnostics })).toEqual([])
  host.fix = true
  host.workspace.isTrusted = false
  expect(host.actions({ uri }, undefined, { diagnostics })).toEqual([])
  host.workspace.isTrusted = true
})

it('đưa test lỗi và ô notebook vào chat, không để nội dung phá khối mã', async () => {
  await host.run('fixTest', { test: { label: 'adds', uri }, message: { message: '\u001b[31mfailed\u001b[0m ```', expectedOutput: '2', actualOutput: '3' } })
  expect(prefill).toHaveBeenLastCalledWith({ text: 'Fix this failing test: adds\n\n````\nfailed ```\n\nExpected:\n2\n\nActual:\n3\n````\n', places: [{ uri, range: undefined }] })
  prefill.mockClear()
  await host.run('fixTest', undefined)
  expect(prefill).not.toHaveBeenCalled()
  await host.run('addCell', { index: 2, document: { getText: () => 'x = 1', languageId: 'python' }, notebook: { uri } })
  expect(prefill).toHaveBeenLastCalledWith({ text: 'Cell 3 of the notebook a.ts:\n```python\nx = 1\n```\n', places: [{ uri }] })
})

it('liệt kê đúng các file đang xung đột khi merge', async () => {
  const cwd = join(home, randomUUID())
  mkdirSync(join(cwd, 'sub'), { recursive: true })
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', '-c', 'commit.gpgsign=false', ...args], { cwd, stdio: 'pipe' })
  const commit = (text: string) => { writeFileSync(join(cwd, 'sub/a b.txt'), text); git('add', '.'); git('commit', '-qm', 'x') }
  git('init', '-qb', 'main')
  commit('1\n')
  git('checkout', '-qb', 'other'); commit('2\n')
  git('checkout', '-q', 'main'); commit('3\n')
  prefill.mockClear()
  Object.assign(chat, { folder: join(cwd, 'sub') })
  await host.run('resolveConflicts')
  expect(prefill).not.toHaveBeenCalled()
  expect(() => git('merge', 'other')).toThrow()
  await host.run('resolveConflicts')
  const [{ text, places }] = prefill.mock.lastCall!
  expect(text).toContain('- @sub/a b.txt\n')
  expect(places).toHaveLength(1)
  expect(places[0].uri.fsPath).toMatch(/a b\.txt$/)
})

it('chỉ điền lệnh cài khi shell chạy được nó', () => {
  expect(installCommand('claude', 'posix')).toBe('curl -fsSL https://claude.ai/install.sh | bash')
  for (const shell of ['cmd', 'unknown'] as const) expect(installCommand('claude', shell)).toBeUndefined()
  if (process.platform !== 'win32') expect(installCommand('claude', 'powershell')).toBeUndefined()
})
