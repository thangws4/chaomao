import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, it, vi } from 'vitest'
import { Session } from '../../src/chat/session'
import { WorkingTree } from '../../src/chat/workingTree'
import { home } from './helpers'

vi.mock('vscode', () => ({ l10n: { t: (s: string) => s } }))

function repository(commit = true) {
  const cwd = mkdtempSync(join(home, 'repo-'))
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', '-c', 'core.autocrlf=false', ...args], { cwd, stdio: 'pipe' })
  const write = (name: string, text: string | Buffer) => writeFileSync(join(cwd, name), text)
  git('init', '-q')
  write('kept.txt', 'one\ntwo\n')
  write('gone.txt', 'old\n')
  write('.gitignore', 'ignored/\n')
  mkdirSync(join(cwd, 'src'))
  mkdirSync(join(cwd, 'ignored'))
  if (commit) { git('add', '-A'); git('commit', '-qm', 'first') }
  return { cwd, git, write }
}
const names = (cwd: string, files: { path: string; oldText: string; newText: string }[]) =>
  Object.fromEntries(files.map(f => [f.path.slice(cwd.length + 1).replaceAll('\\', '/'), [f.oldText, f.newText]]))

it('reports created, changed and deleted files once, with the text before the command', async () => {
  const { cwd, write } = repository()
  write('dirty.txt', 'mine\n')
  const tree = new WorkingTree(cwd)
  expect(await tree.changes()).toEqual([])
  write('kept.txt', 'one\n2\n')
  write('dirty.txt', 'mine\nadded\n')
  write('src/new file.ts', 'export {}\n')
  write('ignored/log.txt', 'no')
  write('image.bin', Buffer.from([1, 0, 2]))
  write('large.txt', 'x'.repeat(300 * 1024))
  rmSync(join(cwd, 'gone.txt'))
  expect(names(cwd, await tree.changes())).toEqual({
    'kept.txt': ['one\ntwo\n', 'one\n2\n'], 'dirty.txt': ['mine\n', 'mine\nadded\n'],
    'src/new file.ts': ['', 'export {}\n'], 'gone.txt': ['old\n', '']
  })
  expect(await tree.changes()).toEqual([])
  write('kept.txt', 'one\ntwo\n')
  rmSync(join(cwd, 'src/new file.ts'))
  expect(names(cwd, await tree.changes())).toEqual({ 'kept.txt': ['one\n2\n', 'one\ntwo\n'], 'src/new file.ts': ['export {}\n', ''] })
})

it('does not report a commit as a change, and leaves the repository alone', async () => {
  const { cwd, git, write } = repository()
  const tree = new WorkingTree(cwd)
  await tree.changes()
  write('kept.txt', 'changed\n')
  await tree.changes()
  git('commit', '-qam', 'second')
  const objects = readdirSync(join(cwd, '.git/objects')).length
  expect(await tree.changes()).toEqual([])
  write('kept.txt', 'again\n')
  expect(names(cwd, await tree.changes())).toEqual({ 'kept.txt': ['changed\n', 'again\n'] })
  expect(readdirSync(join(cwd, '.git/objects'))).toHaveLength(objects)
})

it('works before the first commit and in a subfolder, and stays quiet outside a repository', async () => {
  const { cwd, write } = repository(false)
  const inner = new WorkingTree(join(cwd, 'src'))
  await inner.changes()
  write('outer.txt', 'x\n')
  write('src/a.ts', 'a\n')
  expect(names(cwd, await inner.changes())).toEqual({ 'src/a.ts': ['', 'a\n'] })
  const plain = new WorkingTree(mkdtempSync(join(home, 'plain-')))
  expect(await plain.changes()).toEqual([])
  expect(await plain.changes()).toEqual([])
})

it.skipIf(process.platform === 'win32')('keeps the path of a folder that was opened through a link', async () => {
  const { cwd, write } = repository()
  const link = cwd + '-link'
  symlinkSync(cwd, link)
  const tree = new WorkingTree(link)
  await tree.changes()
  write('new.txt', 'x\n')
  expect((await tree.changes()).map(f => f.path)).toEqual([join(link, 'new.txt')])
})

it('shows what a command of the agent changed, but not twice for an edit tool', { timeout: 15_000 }, async () => {
  const { cwd } = repository()
  const s = new Session(cwd, vi.fn(), vi.fn())
  s.start(Promise.resolve({ file: process.execPath, args: [resolve('test/fakes/acpAgent.mjs')], mode: 'default', env: {} }))
  try {
    await vi.waitFor(() => expect(s.status).toBe('idle'), { timeout: 5000 })
    await s.prompt('claude-shell')
    const tools = () => s.model.items.flatMap(i => i.kind === 'tool' ? [i] : [])
    await vi.waitFor(() => expect(tools().at(-1)?.diffs).toHaveLength(1), { timeout: 5000 })
    expect(tools().map(i => i.diffs?.map(d => [d.path.slice(cwd.length + 1), d.added, d.removed]))).toEqual([
      [['page.html', 2, 0]], [['notes.txt', 1, 0]], [['page.html', 1, 1]]])
    const last = tools().at(-1)!.diffs![0]
    expect(s.model.diffs.get(last.diffId)).toMatchObject({ oldText: '<h1>Hello</h1>\n<p>Text</p>\n', newText: '<h1>Hello</h1>\n<p>New</p>\n' })
    expect(last.preview?.lines).toContainEqual({ kind: 'add', line: 2, text: '<p>New</p>' })
  } finally { await s.dispose() }
})
