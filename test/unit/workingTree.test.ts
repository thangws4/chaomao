import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, it, vi } from 'vitest'
import { Session } from '../../src/chat/session'
import { SharedTree } from '../../src/chat/sharedTree'
import { settledEdits, WorkingTree } from '../../src/chat/workingTree'
import { home } from './helpers'

vi.mock('vscode', () => ({ l10n: { t: (s: string) => s } }))

function repository(commit = true) {
  const cwd = mkdtempSync(join(home, 'repo-'))
  // Maintenance runs in the background after a commit, and puts its lock beside the objects.
  const git = (...args: string[]) => execFileSync('git', ['-c', 'maintenance.auto=false', '-c', 'user.name=t', '-c', 'user.email=t@example.test', '-c', 'core.autocrlf=false', ...args], { cwd, stdio: 'pipe' })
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

it('keeps the changes of two sessions apart that work in the same folder', { timeout: 20_000 }, async () => {
  const { cwd } = repository()
  const sessions = [0, 1].map(() => new Session(cwd, vi.fn(), vi.fn()))
  for (const s of sessions) s.start(Promise.resolve({ file: process.execPath, args: [resolve('test/fakes/acpAgent.mjs')], mode: 'default', env: {} }))
  try {
    for (const s of sessions) await vi.waitFor(() => expect(s.status).toBe('idle'), { timeout: 5000 })
    await Promise.all([sessions[0].prompt('claude-slow-shell'), sessions[1].prompt('claude-other-shell')])
    const found = () => sessions.map(s => s.model.items.flatMap(i => i.kind === 'tool' ? i.diffs?.map(d => i.title + ': ' + d.path.slice(cwd.length + 1)) ?? [] : []))
    await vi.waitFor(() => expect(found()).toEqual([['npm run generate: generated.txt'],
      ['Write edited.txt: edited.txt', 'echo > shell.txt: shell.txt']]), { timeout: 3000 })
  } finally { await Promise.all(sessions.map(s => s.dispose())) }
})

it('gives a change only to a command that can have made it', async () => {
  const { cwd, write } = repository(), a = { unsure: vi.fn() }, b = { unsure: vi.fn() }
  const tree = SharedTree.of(cwd)
  expect(SharedTree.of(cwd)).toBe(tree)
  const run = (owner: object, command: string, waits = false) => Object.assign(tree.begin(owner, waits ? 'waits' : undefined), { command })
  const done = async (work: ReturnType<typeof run>) => Object.keys(names(cwd, await tree.finish(work))).sort()
  // Longer than the allowed delay of a report.
  const pause = () => new Promise(resolve => setTimeout(resolve, 260))
  tree.enter(a)
  await done(run(a, 'true'))
  // What the user or another program wrote before a command is not from it.
  write('before.txt', '1')
  const now = Date.now.bind(Date), clock = vi.spyOn(Date, 'now').mockImplementation(() => now() + 2500)
  try { expect(await done(run(a, 'ls'))).toEqual([]) } finally { clock.mockRestore() }
  // Without another session, the report of a command can be late.
  write('late.txt', '1')
  await pause()
  expect(await done(run(a, 'node late.js'))).toEqual(['late.txt'])
  // The user saved this file while a command ran.
  const during = run(a, 'npm test')
  write('saved.txt', '1')
  SharedTree.saved(join(cwd, 'saved.txt'))
  write('unsaved.txt', '1')
  expect(await done(during)).toEqual(['unsaved.txt'])

  // Two commands at once: only the name of the file can tell whose it is.
  tree.enter(b)
  const first = run(a, 'node one.js'), second = run(b, 'touch named.txt')
  write('named.txt', '1')
  write('unknown.txt', '1')
  expect(await done(first)).toEqual([])
  expect(await done(second)).toEqual(['named.txt'])
  for (const { unsure } of [a, b]) {
    expect(unsure).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ path: join(cwd, 'unknown.txt'), oldText: '', newText: '1',
      added: 1, removed: 0, commands: ['node one.js', 'touch named.txt'] }))
  }

  // A command that waits for the user writes nothing.
  const waiting = run(a, 'rm -r x', true), other = run(b, 'node two.js')
  write('two.txt', '1')
  expect(await done(other)).toEqual(['two.txt'])
  tree.resume(waiting)
  write('three.txt', '1')
  expect(await done(waiting)).toEqual(['three.txt'])

  // An edit tool reports its own change, also while a command of the other session ends.
  const edit = Object.assign(tree.begin(b), { paths: [join(cwd, 'edited.txt')] }), beside = run(a, 'node three.js')
  write('edited.txt', '1')
  write('beside.txt', '1')
  expect(await done(beside)).toEqual(['beside.txt'])
  expect(await tree.finish(edit)).toEqual([])

  // What a stopped turn leaves behind does not go to the next command of the other session.
  run(b, 'node four.js')
  write('stopped.txt', '1')
  tree.leave(b)
  await pause()
  expect(await done(run(a, 'ls'))).toEqual([])
})

it('follows a command in the background, which goes after the others until it writes something', async () => {
  const { cwd, write } = repository(), a = { unsure: vi.fn() }, b = {}, tree = SharedTree.of(cwd), report = vi.fn()
  const found = () => report.mock.calls.flatMap(([files]) => (files as { path: string }[]).map(f => f.path.slice(cwd.length + 1)))
  const run = (owner: object, command: string) => Object.assign(tree.begin(owner), { command })
  const done = async (work: ReturnType<typeof run>) => (await tree.finish(work)).map(f => f.path.slice(cwd.length + 1))
  tree.enter(a)
  tree.enter(b)
  const server = run(a, 'npm run dev')
  await tree.detach(server, report)
  // The turn ends, but the command goes on.
  tree.leave(a)
  const other = run(b, 'node b.js')
  write('b.txt', '1')
  expect(await done(other)).toEqual(['b.txt'])
  await new Promise(resolve => setTimeout(resolve, 50))
  write('server.txt', '1')
  tree.enter(a)
  await vi.waitFor(() => expect(found()).toEqual(['server.txt']))
  // Now it can be from both.
  const next = run(b, 'node b.js')
  write('both.txt', '1')
  expect(await done(next)).toEqual([])
  expect(a.unsure).toHaveBeenCalledOnce()
  write('last.txt', '1')
  expect(await done(server)).toEqual([])
  expect(found()).toEqual(['server.txt', 'last.txt'])
})

it('knows the commands of a folder inside the other one', async () => {
  const { cwd, write } = repository(), a = {}, b = {}, outer = SharedTree.of(cwd), inner = SharedTree.of(join(cwd, 'src'))
  outer.enter(a)
  inner.enter(b)
  await Promise.all([outer.finish(outer.begin(a)), inner.finish(inner.begin(b))])
  const long = Object.assign(outer.begin(a), { command: 'npm test' })
  const edit = Object.assign(inner.begin(b), { paths: [join(cwd, 'src/edited.ts')] })
  write('src/edited.ts', '1')
  expect(await inner.finish(edit)).toEqual([])
  expect(await outer.finish(long)).toEqual([])
  const command = Object.assign(inner.begin(b), { command: 'node b.js' })
  write('src/b.ts', '1')
  expect((await inner.finish(command)).map(f => f.path)).toEqual([join(cwd, 'src/b.ts')])
  expect(await outer.finish(Object.assign(outer.begin(a), { command: 'ls' }))).toEqual([])
})

it('adds what a command writes in the background, also after the turn', { timeout: 15_000 }, async () => {
  const { cwd } = repository(), s = new Session(cwd, vi.fn(), vi.fn())
  const task = (u: { _meta?: Record<string, unknown> | null }) => (u._meta?.claudeCode as { toolResponse?: { backgroundTaskId?: string } } | undefined)?.toolResponse?.backgroundTaskId
  let state: 'running' | 'completed' = 'running'
  s.start(Promise.resolve({ file: process.execPath, args: [resolve('test/fakes/acpAgent.mjs')], mode: 'default', env: {}, backgroundTask: task,
    mayWrite: u => 'toolCallId' in u && u.toolCallId === 'mcp', tasks: () => [{ id: 'job', kind: 'command' as const, name: '', startedAt: 0, state }],
    observe: event => { if (event.type === 'update' && 'content' in event.update && JSON.stringify(event.update.content).includes('job ended')) state = 'completed' } }))
  try {
    await vi.waitFor(() => expect(s.status).toBe('idle'), { timeout: 5000 })
    await s.prompt('claude-background')
    const found = () => s.model.items.flatMap(i => i.kind === 'tool' ? [[i.title, ...i.diffs?.map(d => d.path.slice(cwd.length + 1)) ?? []]] : [])
    expect(s.status).toBe('idle')
    await vi.waitFor(() => expect(found()).toEqual([['node job.js', 'early.txt', 'after.txt'], ['mcp__files__write', 'mcp.txt']]), { timeout: 5000 })
  } finally { await s.dispose() }
})

it('gives a change to its command also when the clock is a little behind the time of the file', async () => {
  const { cwd, write } = repository(), a = {}, b = {}, tree = SharedTree.of(cwd), now = Date.now.bind(Date)
  // Windows moves its clock in steps of up to 16 ms.
  const clock = vi.spyOn(Date, 'now').mockImplementation(() => now() - 16)
  try {
    tree.enter(a)
    tree.enter(b)
    await tree.finish(tree.begin(b))
    const work = Object.assign(tree.begin(a), { command: 'node one.js' })
    write('one.txt', '1')
    expect(names(cwd, await tree.finish(work))).toEqual({ 'one.txt': ['', '1'] })
  } finally { clock.mockRestore() }
})

it('joins the changes that a long command makes to one file', async () => {
  const { cwd, write } = repository(), a = {}, b = {}, tree = SharedTree.of(cwd)
  tree.enter(a)
  tree.enter(b)
  await tree.finish(tree.begin(b))
  const long = Object.assign(tree.begin(a), { command: 'node build.js' })
  for (const text of ['1\n', '1\n2\n']) {
    write('log.txt', text)
    // Each edit of the other session looks at the folder.
    await tree.finish(Object.assign(tree.begin(b), { paths: [join(cwd, 'other.txt')] }))
  }
  expect(names(cwd, await tree.finish(long))).toEqual({ 'log.txt': ['', '1\n2\n'] })
})

it('finds the edits that are committed or gone, also when the file has newer changes', async () => {
  const { cwd, git, write } = repository()
  const edit = (name: string, oldText: string, newText: string) => ({ path: join(cwd, name), oldText, newText })
  const settled = async (...edits: ReturnType<typeof edit>[]) => (await settledEdits(cwd, edits)).map(e => edits.indexOf(e))
  const first = edit('kept.txt', 'one\ntwo\n', 'one\n2\n'), second = edit('kept.txt', '2', 'two\nthree')
  const created = edit('src/new file.ts', '', 'export {}\n'), ignored = edit('ignored/log.txt', '', 'no')
  write('kept.txt', 'one\n2\n')
  write('src/new file.ts', 'export {}\n')
  write('ignored/log.txt', 'no')
  expect(await settled(first, created, ignored)).toEqual([])
  git('add', '-A'); git('commit', '-qm', 'second')
  expect(await settled(first, created, ignored)).toEqual([0, 1])
  // Only the new edit of the same file is open. A CLI can report only the changed part.
  write('kept.txt', 'one\ntwo\nthree\n')
  expect(await settled(first, second)).toEqual([0])
  // A removed line is open until the commit, although the shorter text is in the last commit.
  const removed = edit('kept.txt', 'one\n2', 'one')
  expect(await settled(first, removed)).toEqual([0])
  // Discarded changes are gone too.
  git('checkout', '--', '.')
  expect(await settled(first, second)).toEqual([0, 1])
  git('rm', '-q', 'gone.txt')
  expect(await settled(edit('gone.txt', 'old\n', ''))).toEqual([])
  git('commit', '-qm', 'third')
  expect(await settled(edit('gone.txt', 'old\n', ''))).toEqual([0])
  // The paths of Git start at the top of the repository, not at the open folder.
  const src = join(cwd, 'src')
  write('src/new file.ts', 'export { }\n')
  const own = edit('src/new file.ts', 'export {}\n', 'export { }\n')
  expect(await settledEdits(src, [created, own])).toEqual([created])
})

it('keeps all edits without a repository or a commit', async () => {
  const plain = mkdtempSync(join(home, 'plain-')), { cwd } = repository(false)
  const edits = [{ path: join(plain, 'a.txt'), oldText: '', newText: 'a' }]
  expect(await settledEdits(plain, edits)).toEqual([])
  expect(await settledEdits(cwd, [{ path: join(cwd, 'kept.txt'), oldText: '', newText: 'one\ntwo\n' }])).toEqual([])
})
