import { appendFile, mkdir, realpath, symlink, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { agentCommand, agentHomes, expand, redirect, withScripts } from '../../src/chat/agentCommand'
import { AgentMap } from '../../src/chat/agentMap'
import type { Work } from '../../src/chat/agents'
import type { Segment } from '../../src/chat/conversation'
import type { Account } from '../../src/core/types'
import { modelName, tokenCount } from '../../webview/chat/reader'
import { home } from './helpers'

vi.mock('vscode', () => ({ l10n: { t: (s: string) => s } }))

const cwd = join(home, 'project')
const main: Account = { id: 'm', provider: 'claude', isSystemDefault: true, createdAt: 1, label: 'Main Claude', order: 0 }
const accounts: Account[] = [main,
  { id: 'c1', provider: 'codex', isSystemDefault: true, createdAt: 1, label: 'Codex default', order: 1 },
  { id: 'c2', provider: 'codex', isSystemDefault: false, createdAt: 1, label: 'Codex work', order: 2, homeDir: join(home, 'accounts', 'c2') }]
const row = (type: string, payload: object, at = Date.now()) => JSON.stringify({ timestamp: new Date(at).toISOString(), type, payload }) + '\n'
const event = (payload: object) => row('event_msg', payload)
const step = (item: object) => event({ type: 'item_completed', item })

/** Writes a rollout with the row shapes of Codex 0.179.0. */
async function rollout(codexHome: string, id: string, at: number, meta: object = {}, model?: string, effort?: string) {
  const local = new Date(at - new Date(at).getTimezoneOffset() * 60000).toISOString().slice(0, 19)
  const path = join(codexHome, 'sessions', ...local.slice(0, 10).split('-'), 'rollout-' + local.replaceAll(':', '-') + '-' + id + '.jsonl')
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, row('session_meta', { id, cwd, originator: 'codex_exec', source: 'exec', ...meta }, at) + event({ type: 'task_started' }) +
    (model ? row('turn_context', { model, effort }) : '') + step({ type: 'UserMessage', content: [{ type: 'text', text: 'Task of ' + id }] }))
  return path
}

function map(work: Work[], items: object[] = [], account = main) {
  return new AgentMap({ id: 's', account, session: { cwd, sessionId: 'session-1', tasks: () => work, model: { items } } } as unknown as Segment, () => accounts)
}

const command = (id: string, text: string, startedAt: number, more: Partial<Work> = {}): Work =>
  ({ id, kind: 'command', name: 'Command ' + id, state: 'running', startedAt, command: text, ...more })

it('detects agent CLIs and their settings, but not questions about the CLI', () => {
  expect(agentCommand('cd x && codex exec -m gpt-6.3-astra -c model_reasoning_effort="xhigh" "Review"'))
    .toEqual({ provider: 'codex', model: 'gpt-6.3-astra', effort: 'xhigh' })
  expect(agentCommand('codex review --uncommitted > /tmp/out.txt 2>&1; tail -c 6000 /tmp/out.txt')?.provider).toBe('codex')
  expect(agentCommand('/usr/bin/codex -C /src exec hi')?.provider).toBe('codex')
  expect(agentCommand('claude --model claude-opus-5-6 --effort high -p "hi"')).toEqual({ provider: 'claude', model: 'claude-opus-5-6', effort: 'high' })
  expect(agentCommand('agy -p "hi"')?.provider).toBe('antigravity')
  for (const text of ['which codex && codex --version', 'codex exec --help', 'cat docs/codex-exec.md', 'claude --version', 'echo claude; ls -p'])
    expect(agentCommand(text)).toBeUndefined()
  const homes = (command: string) => agentHomes(command, 'codex', '/normal', '/h')
  expect(homes('codex exec a')).toEqual(['/normal'])
  expect(homes('CODEX_HOME=~/a codex exec x & CODEX_HOME="$HOME/b b" codex exec y')).toEqual(['/h/a', '/h/b b'])
  expect(homes('A=/h/accounts; B=$A/c2; CODEX_HOME="${B}" codex exec x')).toEqual(['/h/accounts/c2'])
  // A folder that cannot be read is unknown, not the normal one.
  expect(homes('for n in a b; do CODEX_HOME=/h/$n codex exec x; done')).toEqual([])
  expect(homes('CODEX_HOME=$(pick) codex exec x')).toEqual([])
  expect(agentHomes("CLAUDE_CONFIG_DIR='/h/c' claude -p hi", 'claude', '/normal', '/h')).toEqual(['/h/c'])
  expect(expand('W=/src; cd $W/math && codex exec -C "$W/math" -m $MODEL', '/h')).toBe('W=/src; cd /src/math && codex exec -C "/src/math" -m $MODEL')
  expect(redirect('codex review > /tmp/out.txt 2>&1; echo "exit $?"')).toBe('/tmp/out.txt')
  expect(redirect('x 2>/dev/null >/dev/null')).toBeUndefined()
  expect(redirect('x > "$OUT"')).toBeUndefined()
})

it('finds the agent CLI in the scripts that a command runs', async () => {
  const dir = join(home, 'scripts'), work = accounts[2].homeDir!
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'run.sh'), '#!/bin/bash\n# run.sh <home>: starts claude -p "x"\nexport CODEX_HOME="$1"; CO=(-m gpt-6.3-astra -c model_reasoning_effort=high)\n' +
    'if [ -s "$2" ]; then codex exec resume "$(cat "$2")" "${CO[@]}"\nelse cat "$2" | codex exec "${CO[@]}" -; fi\n')
  await writeFile(join(dir, 'all.sh'), `C=${work}\nbash run.sh $C a.md &\nbash run.sh "$C" b.md & wait\n`)
  await writeFile(join(dir, 'loop.sh'), 'bash loop.sh\n')
  await writeFile(join(dir, 'build.sh'), '#!/bin/sh\npnpm build\n')
  await writeFile(join(dir, 'plain'), 'codex exec hi\n')
  const read = (text: string, folder = '/') => withScripts(text, folder)
  for (const text of [`sleep 5; cd ${dir}; bash run.sh ${work} a.md > /tmp/a.txt 2>&1; tail -c 9 a.md`, `cd ${dir} && timeout 60 ./run.sh '${work}' a.md`,
    `A=${work}; nohup bash "${dir}/run.sh" $A a.md &`, `cd ${home}; cd scripts; bash -e all.sh`]) {
    const full = read(text)!
    expect(full.startsWith(text)).toBe(true)
    expect(agentCommand(full)).toEqual({ provider: 'codex', model: 'gpt-6.3-astra', effort: 'high' })
    expect(agentHomes(full, 'codex', '/normal')).toEqual([work])
  }
  expect(read('bash run.sh /a', dir)).toBeDefined()
  for (const text of ['cat run.sh', 'bash -n run.sh', 'bash loop.sh', './build.sh', 'bash none.sh', './plain', 'grep codex ./run.sh', 'bash .'])
    expect(read(text, dir)).toBeUndefined()
  // Without a folder, a relative path has no meaning.
  expect(read('bash run.sh /a', '')).toBeUndefined()
})

it('gives commands that waited in the same account one run each', async () => {
  const start = Date.now() - 60000, folder = join(home, 'waited'), codexHome = accounts[2].homeDir!
  await rollout(codexHome, 'wait-1', start + 20000, { cwd: folder }, 'gpt-6.3-astra', 'high')
  await rollout(codexHome, 'wait-2', start + 40000, { cwd: folder }, 'gpt-6.3-astra', 'high')
  const script = (id: string, at: number) => command(id, `cd ${folder}; bash run.sh`, at, { full: `cd ${folder}; bash run.sh\nCODEX_HOME=${codexHome}; codex exec resume 1 || codex exec -` })
  const nodes = await map([script('w1', start), script('w2', start + 2000)]).nodes([])
  expect(nodes.map(n => [n.id, n.kind, n.provider, n.model, n.account])).toEqual([
    ['w1', 'agent', 'codex', 'gpt-6.3-astra', 'Codex work'], ['w2', 'agent', 'codex', 'gpt-6.3-astra', 'Codex work']])
  // A command that starts more runs than it names keeps them, oldest first.
  const one = map([script('w3', start)])
  expect((await one.nodes([])).map(n => [n.id, n.parent])).toEqual([['w3', undefined], ['wait-1', 'w3'], ['wait-2', 'w3']])
  expect((await one.detail('w3'))?.command).toBe(`cd ${folder}; bash run.sh`)
})

it('merges a single Codex run into its command and names its model, effort, account and progress', async () => {
  const start = Date.now() - 60000
  const parent = await rollout(join(home, '.codex'), 'review-request', start + 1000)
  const path = await rollout(join(home, '.codex'), 'reviewer', start + 1000, { parent_thread_id: 'review-request', source: { subagent: 'review' } }, 'gpt-6.2-sol', 'high')
  // These belong to another folder, another client, and an earlier time.
  await rollout(join(home, '.codex'), 'elsewhere', start + 1000, { cwd: '/other' }, 'gpt-x', 'low')
  await rollout(join(home, '.codex'), 'interactive', start + 1000, { originator: 'codex_tui' }, 'gpt-x', 'low')
  await rollout(join(home, '.codex'), 'earlier', start - 600000, {}, 'gpt-x', 'low')
  await symlink(path, join(dirname(path), basename(parent).replace('review-request', 'linked')))
  const agents = map([command('t1', 'codex review --uncommitted > /tmp/none.txt', start)])
  expect(await agents.nodes([])).toEqual([expect.objectContaining({ id: 't1', kind: 'agent', provider: 'codex', name: 'Command t1', model: 'gpt-6.2-sol',
    effort: 'high', account: 'Codex default', state: 'running' })])
  await appendFile(path, step({ type: 'CommandExecution', parsed_cmd: [{ cmd: 'git status' }], exit_code: 0 }) +
    step({ type: 'CommandExecution', command: ['bash', '-lc', 'pnpm test'], exit_code: 1 }) + step({ type: 'Reasoning', summary_text: [] }) +
    event({ type: 'token_count', info: { total_token_usage: { total_tokens: 4200 } } }) + step({ type: 'AgentMessage', content: [{ type: 'Text', text: 'Found sk-abc12345' }] }).slice(0, 40))
  expect((await agents.nodes([]))[0]).toMatchObject({ activity: 'pnpm test', tokens: 4200 })
  expect(await agents.detail('t1')).toEqual({ command: expect.stringContaining('codex review'), prompt: 'Task of reviewer', output: undefined,
    steps: [{ kind: 'command', text: 'git status' }, { kind: 'command', text: 'pnpm test', failed: true }] })
  // The cut line is read once it is complete, and secrets stay on the host.
  await appendFile(path, step({ type: 'AgentMessage', content: [{ type: 'Text', text: 'Found sk-abc12345' }] }).slice(40))
  await agents.nodes([])
  expect((await agents.detail('t1'))?.steps.at(-1)).toEqual({ kind: 'message', text: 'Found [redacted]' })
  expect(agents.target('t1')).toMatchObject({ id: 't1', run: 'reviewer', shared: false })
})

it('shows parallel Codex runs of different accounts below their command', async () => {
  const start = Date.now() - 30000
  const second = accounts[2].homeDir!
  await rollout(second, 'run-a', start + 500, {}, 'gpt-6.3-astra', 'xhigh')
  const done = await rollout(second, 'run-b', start + 600, {}, 'gpt-6.2-sol', 'medium')
  await appendFile(done, event({ type: 'task_complete' }))
  const text = `CODEX_HOME=${second} codex exec "a" & CODEX_HOME=${second} codex exec "b" & wait`
  const agents = map([command('p1', text, start), command('p2', 'pnpm build', start)])
  const nodes = await agents.nodes([])
  expect(nodes.map(n => [n.id, n.parent, n.kind, n.model, n.effort, n.account, n.state])).toEqual([
    ['p1', undefined, 'command', undefined, undefined, 'Codex work', 'running'],
    ['run-a', 'p1', 'agent', 'gpt-6.3-astra', 'xhigh', 'Codex work', 'running'],
    ['run-b', 'p1', 'agent', 'gpt-6.2-sol', 'medium', 'Codex work', 'completed'],
    ['p2', undefined, 'command', undefined, undefined, undefined, 'running']])
  expect(agents.target('run-a')).toMatchObject({ id: 'p1', name: 'Command p1', run: 'run-a', shared: true })
  expect(agents.target('run-b')).toBeUndefined()
  // A later command gets the runs that began after it.
  const later = map([command('q1', text, start - 5000), command('q2', text, start)])
  expect((await later.nodes([])).filter(n => n.parent).map(n => n.parent)).toEqual(['q2', 'q2'])
})

it('names the account of a run in another folder, and never guesses one', async () => {
  const start = Date.now() - 30000, work = accounts[2].homeDir!, folder = join(home, 'worktrees')
  await rollout(work, 'math-run', start + 500, { cwd: join(folder, 'math') }, 'gpt-6.3-astra', 'high')
  const commands = [
    `W=${folder}; cd $W/math && cat $W/brief.md | CODEX_HOME='${work}' codex exec -m gpt-6.3-astra -C $W/math - > $W/math.log`,
    `CODEX_HOME='${work}' codex exec "no log yet"`,
    'CODEX_HOME=$(pick) codex exec "x"', `CODEX_HOME=${home}/unknown codex exec "x"`,
    'claude -p "x"', `CLAUDE_CONFIG_DIR=${home}/unknown claude -p "x"`]
  const agents = map(commands.map((text, i) => command('a' + i, text, start - i * 60000)))
  const nodes = (await agents.nodes([])).filter(n => !n.parent)
  expect(nodes.map(n => n.account)).toEqual(['Codex work', 'Codex work', undefined, undefined, 'Main Claude', undefined])
  expect(nodes[0]).toMatchObject({ model: 'gpt-6.3-astra', effort: 'high' })
  await rollout(work, 'windows-run', start + 20000, { cwd: 'C:\\w\\math' }, 'gpt-6.2-sol', 'low')
  expect((await map([command('w', `cd C:/w/math && CODEX_HOME='${work}' codex exec "x"`, start + 20000)]).nodes([]))[0]).toMatchObject({ model: 'gpt-6.2-sol', effort: 'low' })
  // A Codex session passes its own account on.
  expect((await map([command('b', 'codex exec "x"', start - 600000)], [], accounts[2]).nodes([]))[0].account).toBe('Codex work')
})

it('reads the model, effort and steps of a Claude subagent from its transcript', async () => {
  const dir = join(home, '.claude', 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'), 'session-1', 'subagents')
  await mkdir(dir, { recursive: true })
  const line = (value: object) => JSON.stringify(value) + '\n'
  await writeFile(join(dir, 'agent-abe2.jsonl'), line({ type: 'user', message: { content: 'Review auth' } }) +
    line({ type: 'assistant', effort: 'medium', message: { model: 'claude-sonnet-5-6', content: [{ type: 'tool_use', name: 'Bash', input: { command: 'ls' } }] } }) +
    line({ type: 'assistant', effort: 'medium', message: { model: 'claude-sonnet-5-6', content: [{ type: 'tool_use', name: 'Read', input: { file_path: 'a.ts' } }] } }) +
    line({ type: 'assistant', message: { model: '<synthetic>', content: [{ type: 'text', text: 'API error' }] } }))
  const agents = map([{ id: 'abe2', kind: 'agent', name: 'Review auth', type: 'Explore', state: 'running', startedAt: 1 },
    { id: 'new', kind: 'agent', name: 'Starting', model: 'claude-haiku-4-5', state: 'running', startedAt: 1 }],
  [{ kind: 'subagent', id: '3', name: 'Review auth', task: '', state: 'running' }])
  expect(await agents.nodes([])).toEqual([
    expect.objectContaining({ id: 'abe2', provider: 'claude', model: 'claude-sonnet-5-6', effort: 'medium', account: 'Main Claude', type: 'Explore', activity: 'API error' }),
    expect.objectContaining({ id: 'new', model: 'claude-haiku-4-5', effort: undefined })])
  expect((await agents.detail('abe2'))?.steps.slice(0, 2)).toEqual([{ kind: 'command', text: 'ls' }, { kind: 'tool', text: 'Read a.ts' }])
  expect(agents.target('abe2')).toMatchObject({ subagent: true })
})

it.skipIf(process.platform === 'win32')('finds the Codex log of a folder that was opened through a link', async () => {
  const real = join(await realpath(home), 'real-project'), link = join(home, 'link-project')
  await mkdir(real)
  await symlink(real, link)
  const start = Date.now() - 30000, codexHome = join(home, 'linked-codex')
  await rollout(codexHome, 'linked-run', start + 1000, { cwd: real }, 'gpt-6.2-sol')
  const work = [command('l1', `CODEX_HOME=${codexHome} codex exec "a"`, start)]
  const agents = new AgentMap({ id: 's', account: main, session: { cwd: link, sessionId: 'session-1', tasks: () => work, model: { items: [] } } } as unknown as Segment, () => accounts)
  expect((await agents.nodes([]))[0]).toMatchObject({ id: 'l1', model: 'gpt-6.2-sol' })
})

it('keeps subagent cards of other providers and never offers to steer a finished one', async () => {
  const agents = map([], [{ kind: 'subagent', id: '3', name: 'Reviewer', task: 'Check', state: 'running' },
    { kind: 'subagent', id: '4', name: 'Done', task: '', state: 'completed' }], accounts[1])
  expect((await agents.nodes([])).map(n => [n.id, n.provider, n.account, n.state])).toEqual([
    ['item-3', 'codex', 'Codex default', 'running'], ['item-4', 'codex', 'Codex default', 'completed']])
  expect(agents.target('item-3')).toMatchObject({ name: 'Reviewer' })
  expect(agents.target('item-4')).toBeUndefined()
  expect(agents.target('unknown')).toBeUndefined()
})

it('uses the redirected file when Codex writes no session log', async () => {
  const file = join(home, 'codex-review.txt')
  await writeFile(file, 'model: gpt\nreading files\n')
  const agents = map([command('o1', `cd /x && codex exec "a" > ${file} 2>&1`, Date.now() + 500)])
  await agents.nodes([])
  expect((await agents.detail('o1'))?.output).toBe('model: gpt\nreading files')
  const old = map([command('o2', `codex exec "a" > ${file}`, Date.now() + 60000)])
  await old.nodes([])
  expect((await old.detail('o2'))?.output).toBeUndefined()
})

it('shortens model names and token counts without hiding unknown names', () => {
  expect(['claude-opus-5-6', 'claude-sonnet-5-6[1m]', 'claude-haiku-4-5-20251001', 'gpt-6.2-sol', 'gpt-6', 'o9-mini', 'Large'].map(modelName))
    .toEqual(['Opus 5.6', 'Sonnet 5.6 [1m]', 'Haiku 4.5', 'GPT-6.2 Sol', 'GPT-6', 'o9-mini', 'Large'])
  expect([999, 41200, 999499, 2884318].map(tokenCount)).toEqual(['999', '41K', '999K', '2.9M'])
})
