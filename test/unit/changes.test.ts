import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import type { Uri, WebviewView } from 'vscode'
import { Changes, reason, type ChangesMessage } from '../../src/chat/changes'
import type { Segment } from '../../src/chat/conversation'
import type { Unclear } from '../../src/chat/sharedTree'
import { Transcript } from '../../src/chat/model'
import type { ProviderId } from '../../src/core/types'
import { home } from './helpers'

vi.mock('vscode', () => ({
  commands: { executeCommand: vi.fn() },
  l10n: { t: (s: string, ...args: unknown[]) => s.replace(/\{(\d)\}/g, (_, i) => String(args[i])) },
  Uri: { joinPath: () => '' }
}))

const cwd = join('/', 'work')
function part(id: string, provider: ProviderId = 'claude', title?: string) {
  const model = new Transcript(vi.fn())
  const say = (sessionUpdate: 'user_message_chunk' | 'agent_message_chunk', text: string) => model.update({ sessionUpdate, content: { type: 'text', text } })
  const session = { cwd, model, running: false, unclear: [] as Unclear[], lifetime: new AbortController(), tasks: () => [] }
  let call = 0
  return {
    session,
    value: { id, title, account: { provider }, session } as unknown as Segment,
    user: (text: string) => model.put({ kind: 'user', id: model.nextId, text, attachments: [] }),
    agent: (text: string) => say('agent_message_chunk', text),
    edit: (path: string, newText: string, status: 'pending' | 'completed' | 'failed' = 'completed', description?: string) =>
      model.update({ sessionUpdate: 'tool_call', toolCallId: String(call++), title: 'Edit', kind: description ? 'execute' : 'edit', status,
        rawInput: description ? { command: 'x', description } : {}, content: [{ type: 'diff', path, oldText: 'a\n', newText }] })
  }
}

function view() {
  const open = vi.fn(), changes = new Changes({} as Uri, open, () => ({ names: {}, icons: {}, fonts: {} })), postMessage = vi.fn<(m: ChangesMessage) => void>()
  let send: (m: unknown) => void = () => {}
  const host = { description: '', onDidDispose() {}, webview: { postMessage, asWebviewUri: String,
    onDidReceiveMessage: (f: typeof send) => { send = f } } }
  changes.resolveWebviewView(host as unknown as WebviewView)
  return { changes, open, host, postMessage, send: (m: unknown) => send(m), last: () => postMessage.mock.lastCall![0] }
}

it('groups finished edits by request and by the reason of the agent', () => {
  const { changes, host, last, open, send } = view()
  const main = part('main'), task = part('task', 'codex', 'Add tests')
  main.user('Fix the\n timer')
  main.agent('I looked at it.\n\nNow I **round up** in `timer.ts`:')
  main.edit(join(cwd, 'src/timer.ts'), 'a\nb\n')
  main.edit('src/timer.ts', 'c\n')
  main.edit('page.html', 'a\nd\n', 'completed', 'Update the page')
  main.edit(join('/', 'other/secret.ts'), 'x\n')
  main.edit('denied.ts', 'x\n', 'failed')
  main.edit('waiting.ts', 'x\n', 'pending')
  main.user('Rename it')
  main.edit('b.ts', 'b\n')
  changes.update([main.value])
  task.user('A long prompt')
  task.edit('b.test.ts', 'b\n')
  changes.update([task.value, main.value])

  expect(host.description).toBe('AI Diff +5 −3')
  expect(last().groups).toMatchObject([
    { title: 'Add tests', agent: 'Codex', files: '1 file' },
    { title: 'Rename it', agent: 'Claude', steps: [{ note: undefined, edits: [{ name: 'b.ts', folder: '' }] }] },
    { title: 'Fix the timer', files: '2 files', steps: [
      { note: 'Now I round up in timer.ts', edits: [{ name: 'timer.ts', folder: 'src', added: 1, removed: 0 }, { name: 'timer.ts', added: 1, removed: 1 }] },
      { note: 'Update the page', edits: [{ name: 'page.html' }] }] }
  ])
  send(last().groups[2].steps[0].edits[1].key)
  expect(open).toHaveBeenCalledExactlyOnceWith({ session: main.value.session, id: '3', index: 0 }, ' (4/5)')
  send('main/99/0')
  expect(open).toHaveBeenCalledOnce()
})

it('numbers repeated edits across steps and opens each one separately', () => {
  const { changes, last, send, open } = view(), main = part('main')
  main.user('Fix the timer')
  main.edit('src/timer.ts', 'b\n')
  main.agent('Adjust the delay')
  main.edit('src/timer.ts', 'c\n')
  changes.update([main.value])
  const [group] = last().groups
  expect(group.files).toBe('1 file')
  expect(group.steps.map(step => step.edits[0].position)).toEqual(['1/2', '2/2'])
  expect(group.steps.map(step => step.edits[0].positionLabel)).toEqual(['Edit 1 of 2 in this file', 'Edit 2 of 2 in this file'])
  for (const step of group.steps) send(step.edits[0].key)
  expect(open.mock.calls.map(([edit]) => edit.id)).toEqual(['1', '3'])
})

it('goes through the changes in the order of the list, also from one that is not listed', () => {
  const { changes, open } = view(), main = part('main'), { session } = main.value
  main.user('First')
  main.edit('a.ts', 'b\n')
  changes.step(undefined, 1)
  expect(open).not.toHaveBeenCalled()
  changes.update([main.value])
  // The only change is already open.
  changes.step({ session, id: '1', index: 0 }, 1)
  expect(open).not.toHaveBeenCalled()
  main.edit('b.ts', 'b\n')
  main.user('Second')
  main.edit('c.ts', 'b\n')
  changes.update([main.value])
  // The newest request is on top.
  const step = (id: string, by: 1 | -1) => {
    changes.step({ session, id, index: 0 }, by)
    const [edit, position] = open.mock.lastCall as [{ id: string }, string]
    return edit.id + position
  }
  expect([step('4', 1), step('1', 1), step('2', 1)]).toEqual(['1 (2/3)', '2 (3/3)', '4 (1/3)'])
  expect([step('4', -1), step('2', -1), step('1', -1)]).toEqual(['2 (3/3)', '1 (2/3)', '4 (1/3)'])
  expect([step('99', 1), step('99', -1)]).toEqual(['4 (1/3)', '2 (3/3)'])
})

it('sends the changes when the page is ready and when the edits differ', () => {
  const { changes, postMessage, last, send } = view(), { value, edit, agent } = part('a')
  send('ready')
  expect(last()).toEqual({ files: { names: {}, icons: {}, fonts: {} }, groups: [], empty: expect.any(String), birds: [], running: 'No agents running' })
  edit('a.ts', 'b\n')
  changes.update([value])
  expect(last().groups[0].title).toBe('Changes without a message')
  postMessage.mockClear()
  agent('done')
  changes.update([value])
  expect(postMessage).not.toHaveBeenCalled()
  changes.update([])
  expect(last().groups).toEqual([])
})

it('sends the birds when the running agents differ, and keeps the changes', () => {
  const { changes, postMessage, last } = view(), a = part('a'), b = part('b', 'codex'), c = part('c')
  a.edit('a.ts', 'b\n')
  const parts = [b.value, a.value, c.value]
  changes.update(parts)
  postMessage.mockClear()
  for (const { session } of [a, b, c]) session.running = true
  changes.update(parts)
  changes.update(parts)
  expect(postMessage).toHaveBeenCalledOnce()
  expect(last()).toMatchObject({ birds: ['claude', 'claude', 'codex'], running: 'Claude × 2 · Codex × 1', groups: [{ steps: [{}] }] })
})

it('drops a request after its commit, and shows it again if the commit is undone', async () => {
  const folder = mkdtempSync(join(home, 'changes-'))
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', ...args], { cwd: folder, stdio: 'pipe' })
  const { changes, host, last } = view(), main = part('main')
  main.value.session = Object.assign(main.session, { cwd: folder }) as unknown as Segment['session']
  git('init', '-q')
  git('commit', '-qm', 'empty', '--allow-empty')
  writeFileSync(join(folder, 'a.ts'), 'b\n')
  main.user('First')
  main.edit(join(folder, 'a.ts'), 'b\n')
  changes.update([main.value])
  await changes.check()
  expect(last().groups.map(g => g.title)).toEqual(['First'])
  git('add', '-A'); git('commit', '-qm', 'a')
  await changes.check()
  expect(last().groups).toEqual([])
  expect(host.description).toBe('')
  git('reset', '-q', '--soft', 'HEAD~1')
  await changes.check()
  expect(last().groups.map(g => g.title)).toEqual(['First'])
})

it('puts changes that can be from two conversations in a group of their own, once', () => {
  const { changes, host, last, open, send } = view(), a = part('a'), b = part('b', 'codex')
  a.user('First')
  a.edit('a.ts', 'b\n')
  const change = (name: string): Unclear => ({ id: name, path: join(cwd, name), oldText: '', newText: 'x\n', added: 1, removed: 0, commands: ['npm run\n gen', 'node b.js'] })
  const shared = change('src/gen.ts')
  a.session.unclear = [shared]
  // A folder around this one reports the same change with an ID of its own.
  b.session.unclear = [shared, { ...shared, id: 'again' }, change('other.ts')]
  changes.update([a.value, b.value])
  expect(last().groups).toMatchObject([{ title: 'First' }, { key: 'unclear', title: 'Not clear which conversation', files: '2 files',
    steps: [{ note: 'npm run gen · node b.js', edits: [{ name: 'gen.ts', folder: 'src', added: 1 }, { name: 'other.ts', folder: '' }] }] }])
  expect(host.description).toBe('AI Diff +3 −1')
  send('unclear/src/gen.ts')
  expect(open).toHaveBeenLastCalledWith({ unclear: shared }, ' (2/3)')
  changes.step({ unclear: shared }, 1)
  expect(open).toHaveBeenLastCalledWith({ unclear: b.session.unclear[2] }, ' (3/3)')
  changes.step({ unclear: shared }, -1)
  expect(open).toHaveBeenLastCalledWith({ session: a.value.session, id: '1', index: 0 }, ' (1/3)')
})

it('takes the reason from the last paragraph and skips code', () => {
  expect(reason('First.\n\n- See [the docs](https://x.y)\n\n```ts\nconst a = 1\n\nb()\n```\n')).toBe('See the docs')
  expect(reason('```ts\nstill open\n\nb()')).toBeUndefined()
  expect(reason('  \n')).toBeUndefined()
})

it('leaves out changes that were rewound and those that a fork repeats', () => {
  const { changes, host, last } = view(), original = part('a'), fork = part('b')
  const fill = ({ user, edit }: typeof original) => {
    user('First')
    edit(join(cwd, 'a.ts'), 'b\n')
    edit(join(cwd, 'b.ts'), 'b\n')
  }
  fill(original)
  original.user('Second')
  original.edit(join(cwd, 'a.ts'), 'c\n')
  original.edit(join(cwd, 'c.ts'), 'c\n')
  fill(fork)
  fork.edit(join(cwd, 'd.ts'), 'd\n')
  const names = () => last().groups.map(g => [g.title, ...g.steps.flatMap(s => s.edits).map(e => e.name)])
  changes.update([original.value, fork.value])
  expect(names()).toEqual([['First', 'd.ts'], ['Second', 'a.ts', 'c.ts'], ['First', 'a.ts', 'b.ts']])

  const { model } = original.value.session
  model.rewind(3, path => path.endsWith('a.ts'))
  changes.update([original.value, fork.value])
  expect(names()).toEqual([['First', 'd.ts'], ['Second', 'c.ts'], ['First', 'a.ts', 'b.ts']])
  // Going back further takes the rest, also in the copy.
  model.rewind(0, () => true)
  changes.update([original.value, fork.value])
  expect(names()).toEqual([['First', 'd.ts']])
  expect(host.description).toBe('AI Diff +1 −1')
  // A later point has the earlier changes again.
  model.rewind(3, () => true)
  changes.update([original.value])
  expect(names()).toEqual([['First', 'a.ts', 'b.ts']])
})
