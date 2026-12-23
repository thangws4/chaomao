import { join } from 'node:path'
import { beforeEach, expect, it, vi } from 'vitest'
import { withEditorHooks } from '../../src/chat/agents/claude/editorHooks'
import { EditorSync, openFiles } from '../../src/chat/editorSync'
import { plain, Terminals } from '../../src/chat/terminals'

const host = vi.hoisted(() => {
  const event = () => {
    const listeners = new Set<(value: unknown) => void>()
    return { on: (f: (value: never) => void) => { listeners.add(f as never); return { dispose: () => listeners.delete(f as never) } },
      fire: (value: unknown) => { for (const f of [...listeners]) f(value) } }
  }
  class Input { constructor(readonly uri: unknown) {} }
  const checked = event(), start = event(), end = event(), close = event(), config = event()
  return {
    off: new Set<string>(), checked, start, end, close, config,
    languages: { getDiagnostics: vi.fn(() => [] as unknown[]), onDidChangeDiagnostics: checked.on },
    workspace: { textDocuments: [] as unknown[], onDidChangeConfiguration: config.on,
      getConfiguration: () => ({ get: (name: string, value: boolean) => value && !host.off.has(name) }) },
    window: { tabGroups: { all: [] as unknown[] }, onDidStartTerminalShellExecution: start.on, onDidEndTerminalShellExecution: end.on, onDidCloseTerminal: close.on },
    TabInputText: Input, TabInputTextDiff: class {}, TabInputNotebook: class {}, TabInputCustom: class {}
  }
})
vi.mock('vscode', () => host)

const cwd = '/work/p', path = join(cwd, 'a.ts')
const uri = (fsPath = path) => ({ scheme: 'file', fsPath })
const problem = (message: string, line = 0, severity = 0) => ({ message, severity, source: 'ts', code: 2322, range: { start: { line } } })
const show = (...list: unknown[]) => host.languages.getDiagnostics.mockReturnValue([[uri(), list]])
beforeEach(() => {
  host.off.clear()
  host.workspace.textDocuments = []
  show()
})

it('lưu đúng file mà Claude sắp đọc, và báo khi file trên đĩa vẫn cũ', async () => {
  const save = vi.fn(async () => true), other = vi.fn()
  host.workspace.textDocuments = [{ isDirty: true, uri: uri(join(cwd, 'b.ts')), save: other }, { isDirty: true, uri: uri(), save }]
  const sync = new EditorSync(cwd)
  expect(await sync.tool({ event: 'before', edits: false, path })).toEqual({ context: undefined })
  expect(save).toHaveBeenCalledOnce()
  save.mockClear()
  await sync.tool({ event: 'before', path: cwd + '/src/../a.ts' })
  expect(save).toHaveBeenCalledOnce()
  // Two tools at once wait for the same save.
  save.mockClear()
  expect(await Promise.all([1, 2].map(() => sync.tool({ event: 'before', path })))).toEqual([{ context: undefined }, { context: undefined }])
  expect(save).toHaveBeenCalledOnce()
  save.mockResolvedValueOnce(false)
  expect((await sync.tool({ event: 'before', path })).context).toContain('unsaved changes to a.ts')
  save.mockRejectedValueOnce(new Error('private'))
  expect((await sync.tool({ event: 'before', path })).context).toContain('unsaved changes to a.ts')
  save.mockClear()
  host.off.add('autosave')
  expect((await sync.tool({ event: 'before', path })).context).toContain('unsaved changes to a.ts')
  for (const value of [undefined, {}, { event: 'before', path: 'a.ts' }, { event: 'before', path: '/work/other/a.ts' }]) expect(await sync.tool(value)).toEqual({})
  expect(save).not.toHaveBeenCalled()
  expect(other).not.toHaveBeenCalled()
})

it('chỉ báo lỗi mới, một lần, kể cả khi dòng đổi hoặc language server trả lời muộn', async () => {
  const sync = new EditorSync(cwd)
  const before = () => sync.tool({ event: 'before', edits: true, path }), after = async () => (await sync.tool({ event: 'after', edits: true, path })).context
  show(problem('old', 3), problem('hint', 0, 3))
  await before()
  show(problem('old', 9), problem('new', 4), problem('old', 12), problem('hint 2', 0, 3))
  expect(await after()).toBe('VS Code shows new problems after your edits:\n- a.ts:5 error new (ts 2322)\n- a.ts:13 error old (ts 2322)')
  expect(await after()).toBeUndefined()
  // The server clears its list for a moment while it checks.
  show()
  await before()
  expect(await after()).toBeUndefined()
  show(problem('old', 9), problem('late', 1, 1))
  expect((await sync.tool({ event: 'after', path: join(cwd, 'b.ts') })).context).toContain('- a.ts:2 warning late')
  host.off.add('reportProblems')
  show(problem('unwanted'))
  expect(await after()).toBeUndefined()
})

it('chờ language server kiểm tra xong file đang mở, nhưng không chờ mãi', async () => {
  vi.useFakeTimers()
  try {
    host.workspace.textDocuments = [{ isDirty: false, uri: uri() }]
    const sync = new EditorSync(cwd)
    await sync.tool({ event: 'before', edits: true, path })
    const answer = sync.tool({ event: 'after', path })
    await vi.advanceTimersByTimeAsync(700)
    show(problem('new'))
    host.checked.fire({ uris: [uri()] })
    await vi.advanceTimersByTimeAsync(300)
    expect((await answer).context).toContain('new')
    const done = vi.fn()
    void sync.tool({ event: 'after', path }).then(done)
    for (let i = 0; i < 14; i++) { host.checked.fire({ uris: [uri()] }); await vi.advanceTimersByTimeAsync(100) }
    expect(done).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(200)
    expect(done).toHaveBeenCalledOnce()
  } finally { vi.useRealTimers() }
})

it('hook của adapter gửi đúng câu hỏi và không chặn tool khi extension không trả lời', async () => {
  const request = vi.fn(async (): Promise<unknown> => ({ context: 'note' }))
  const own = { matcher: 'Bash', hooks: [] }
  const options = { model: 'x', hooks: { PreToolUse: [own], Stop: [] } }
  const { hooks, ...rest } = withEditorHooks(options, { request })
  expect(rest).toEqual({ model: 'x' })
  expect(hooks).toMatchObject({ PreToolUse: [own, { matcher: 'Read|Edit|Write' }], PostToolUse: [{ matcher: 'Edit|Write' }], Stop: [] })
  const run = (event: 'PreToolUse' | 'PostToolUse', tool_name: string) =>
    hooks[event].at(-1)!.hooks[0]({ hook_event_name: event, tool_name, tool_input: { file_path: path } }, undefined, { signal: new AbortController().signal })
  expect(await run('PreToolUse', 'Read')).toEqual({ hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: 'note' } })
  expect(request).toHaveBeenLastCalledWith('chaomao/tool', { event: 'before', path, edits: false }, expect.anything())
  request.mockResolvedValueOnce({})
  expect(await run('PostToolUse', 'Edit')).toEqual({})
  expect(request).toHaveBeenLastCalledWith('chaomao/tool', { event: 'after', path, edits: true }, expect.anything())
  request.mockRejectedValueOnce(new Error('closed'))
  expect(await run('PreToolUse', 'Write')).toEqual({})
})

it('chỉ liệt kê tab là file trong dự án, file đang xem ở đầu', () => {
  const tab = (file: string, isActive = false, isDirty = false) => ({ input: new host.TabInputText(uri(file)), isActive, isDirty })
  host.window.tabGroups.all = [{ isActive: false, tabs: [tab(join(cwd, 'b.ts'), true, true), tab('/work/private.ts'), { input: undefined }] },
    { isActive: true, tabs: [tab(join(cwd, 'src/c.ts')), tab(path, true)] }]
  expect(JSON.parse(openFiles(cwd))).toEqual({ total: 3, files: [{ file: 'a.ts', visible: true, active: true, unsaved: false },
    { file: 'b.ts', visible: true, active: false, unsaved: true }, { file: 'src/c.ts', visible: false, active: false, unsaved: false }] })
})

it('làm sạch output của terminal và che chuỗi giống mật khẩu', () => {
  expect(plain('\u001b]633;C\u0007\u001b[31mred\u001b[0m\r\n10%\r50%\r100%\r\nab\u0008c\r\n')).toBe('red\n100%\nac')
  expect(plain('ok\nAPI_TOKEN=abc123\nhttps://me:pass@host/x\nhttp://localhost:5173/')).toBe('ok\nAPI_[redacted]\nhttps://me:[redacted]@host/x\nhttp://localhost:5173/')
  expect(plain('login --password hunter2 --api-key "a b" -v')).toBe('login --password [redacted] --api-key [redacted] -v')
  expect(plain('npm_' + 'a1'.repeat(18))).toBe('[redacted]')
  expect(plain('a\u001bPq#0~~\u001b\\b\u001b]52;c;cHJpdmF0ZQ==')).toBe('ab')
})

it('chỉ nhớ lệnh trong dự án, và quên khi đóng terminal hoặc tắt setting', async () => {
  const terminals = new Terminals()
  const run = async (command: string, output: string[], { folder = cwd, terminal = { name: 'bash' }, code = 0 as number | null } = {}) => {
    const execution = { commandLine: { value: command }, cwd: folder ? { fsPath: folder } : undefined, read: async function* () { yield* output } }
    host.start.fire({ terminal, execution })
    await new Promise(resolve => setImmediate(resolve))
    if (code !== null) host.end.fire({ execution, exitCode: code })
  }
  const list = (...args: [string?, number?]) => JSON.parse(terminals.recent(cwd, ...args))
  await run('npm test', ['1 failed\r\n'], { code: 1 })
  await run('npm run dev', ['ready'], { code: null })
  await run('ls', ['private'], { folder: '/work/other' })
  await run('ls', ['private'], { folder: '' })
  await run("CODEX_HOME='/a b' codex exec private", ['private'])
  await run('/usr/bin/claude', ['private'])
  for (const command of ['npx -y @openai/codex@latest', 'sudo claude', 'cd /a && claude --resume', 'bash -lc "codex exec x"', '"/opt/a/claude" -p x']) await run(command, ['private'])
  await run('vim', ['\u001b[?10', '49h', 'drawing'])
  expect(list()).toMatchObject({ older: 0, commands: [{ command: 'vim', output: '[full-screen program]' },
    { command: 'npm run dev', running: true, output: 'ready' }, { terminal: 'bash', command: 'npm test', exitCode: 1, output: '1 failed' }] })
  expect(JSON.stringify(list())).not.toContain('private')
  expect(list('TEST').commands).toHaveLength(1)
  expect(list('', 1)).toMatchObject({ older: 2, commands: [{ command: 'vim' }] })
  await run('big', ['SECRET_TOKEN=' + 'x'.repeat(50_000), 'y'.repeat(20_000) + '\n', 'end'])
  const [big] = list('big').commands
  expect(big.output).toBe('[earlier output cut]\nend')
  await run('one line', ['TOKEN=' + 'x'.repeat(70_000)])
  expect(list('one line').commands[0].output).toBe('[earlier output cut]\n')
  await run('key', ['-----BEGIN PRIVATE KEY-----\n' + 'x\n'.repeat(40_000) + '-----END PRIVATE KEY-----\nend'])
  expect(list('key').commands[0].output).toBe('[earlier output cut]\n[redacted]\nend')
  const terminal = { name: 'other' }
  await run('make', ['done'], { terminal })
  host.close.fire(terminal)
  expect(list('make').commands).toEqual([])
  host.off.add('readTerminals')
  host.config.fire({})
  expect(list()).toHaveProperty('error')
  host.off.clear()
  expect(list().commands).toEqual([])
  terminals.dispose()
})
