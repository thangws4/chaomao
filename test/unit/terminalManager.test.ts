import { execFileSync, spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { accountEnv, inheritedOverrides, processEnv, type Env } from '../../src/core/env'
import { quoteArgv, shellKind, TerminalManager } from '../../src/core/terminalManager'
import type { ProviderAdapter } from '../../src/core/types'
import { account, home } from './helpers'

it('POSIX khôi phục đúng argv kể cả lệnh con, nháy, khoảng trắng và chuỗi rỗng', () => {
  const args = ['a b', "a'b", '"', '', '$(exit 9); * & | $HOME', 'C:\\path\\']
  const line = quoteArgv(['printf', '%s\\0', ...args], 'posix')
  if (process.platform !== 'win32') {
    const raw = execFileSync('/bin/sh', ['-c', line], { cwd: home, env: { HOME: home }, encoding: 'utf8' })
    expect(raw.split('\0')).toEqual([...args, ''])
  }
})

it('PowerShell dùng call operator và nháy đơn kép cho apostrophe', () => {
  const shell = shellKind('C:\\Program Files\\PowerShell\\pwsh.exe')
  expect(quoteArgv(['my cli', "a'b", '; $(& whoami)'], shell)).toBe("& 'my cli' 'a''b' '; $(& whoami)'")
  for (const arg of ['’ ; exit', '"dq"', '', 'C:\\a b\\']) expect(() => quoteArgv(['exe', arg], shell)).toThrow()
})

it('nhận diện preview, escape fish và không giả định shell lạ là POSIX', () => {
  expect(shellKind('pwsh-preview.exe')).toBe('powershell')
  expect(quoteArgv(['cli', "a\\'b"], shellKind('/bin/fish'))).toBe("'cli' 'a\\\\\\'b'")
  for (const file of ['nu', 'tcsh', 'xonsh']) expect(() => quoteArgv(['cli'], shellKind(file))).toThrow()
})

it('cmd gửi lệnh nguyên vẹn vào terminal native khi thiếu Shell Integration', async () => {
  const file = 'C:\\Windows\\System32\\cmd.exe'
  const argv = ['codex', '--no-daemon']
  const terminal = { name: 'cmd', show: vi.fn(), sendText: vi.fn(), dispose: vi.fn() }
  const subscribe = () => ({ dispose() {} })
  const manager = new TerminalManager({
    shell: () => file, reuse: () => false, column: () => 2, create: () => terminal,
    onIntegration: subscribe, onEnd: subscribe, onClose: subscribe
  }, vi.fn(), vi.fn())
  vi.useFakeTimers()
  try {
    const pending = manager.create('demo', 'cmd', {}, argv)
    await vi.advanceTimersByTimeAsync(3000)
    await pending
    expect(terminal.sendText).toHaveBeenCalledWith('"codex" "--no-daemon"')
  } finally { manager.dispose(); vi.useRealTimers() }
})

it('cmd bảo vệ metacharacter, nháy kép và backslash cuối theo CRT', () => {
  const shell = shellKind('C:\\windows\\CMD.EXE')
  expect(quoteArgv(['my cli.exe', 'a & b | x < > ^', '', 'a"b', 'x\\'], shell))
    .toBe('"my cli.exe" "a & b | x < > ^" "" "a"\\^""b" "x\\\\"')
  for (const unsafe of ['%PATH%', '!VAR!']) expect(() => quoteArgv(['exe', unsafe], shell)).toThrow()
})

it.each(['posix', 'powershell', 'cmd'] as const)('%s từ chối ký tự điều khiển', shell => {
  for (const char of ['\n', '\r', '\0', '\x1b']) expect(() => quoteArgv(['echo', char], shell)).toThrow()
})

it('System default gỡ home kế thừa và biến đăng nhập mà không sửa env gốc', () => {
  const base = { PATH: 'keep', claude_config_dir: 'override', CODEX_HOME: 'override',
    CLAUDE_SECURESTORAGE_CONFIG_DIR: 'override', OPENAI_API_KEY: 'override', CODEX_SQLITE_HOME: 'override' }
  const patch = accountEnv({ ...account('c', 'codex'), isSystemDefault: true })
  expect(processEnv(patch, base, true)).toEqual({ PATH: 'keep' })
  expect(base.CODEX_HOME).toBe('override')
  expect(inheritedOverrides(base)).toContain('claude_config_dir')
})

it.each([
  ['claude', 'CLAUDE_CONFIG_DIR', ['ANTHROPIC_API_KEY','ANTHROPIC_AUTH_TOKEN','CLAUDE_CODE_OAUTH_TOKEN',
    'ANTHROPIC_PROFILE','ANTHROPIC_CONFIG_DIR','CLAUDE_SECURESTORAGE_CONFIG_DIR']],
  ['codex', 'CODEX_HOME', ['OPENAI_API_KEY','CODEX_API_KEY','CODEX_ACCESS_TOKEN','CODEX_SQLITE_HOME']]
] as const)('%s cô lập home kể cả khi thừa biến xác thực', (provider, key, vars) => {
  const a = account('c', provider)
  const base = Object.fromEntries([...vars, key].map(k => [k, 'override']))
  expect(processEnv(accountEnv(a), base)).toEqual({ [key]: a.homeDir })
})

it('agy giữ HOME cho shell, đổi XDG cho CLI và gỡ biến thay thế login', () => {
  const a = account('d', 'antigravity')
  const base = { HOME: home, XDG_STATE_HOME: home, GEMINI_API_KEY: 'x', GOOGLE_API_KEY: 'x',
    GOOGLE_APPLICATION_CREDENTIALS: 'x', AGY_ADC_AUTH: 'x', AGY_CLI_FORCE_FILE_TOKEN_STORAGE: 'x' }
  expect(processEnv(accountEnv(a), base)).toEqual({ HOME: home, XDG_STATE_HOME: home })
  expect(processEnv(accountEnv(a, 'process'), base)).toEqual({
    HOME: a.homeDir, XDG_CONFIG_HOME: join(home, 'd', '.config'), XDG_CACHE_HOME: join(home, 'd', '.cache'),
    XDG_STATE_HOME: join(home, 'd', '.local/state'), XDG_DATA_HOME: join(home, 'd', '.local/share'),
    AGY_CLI_FORCE_FILE_TOKEN_STORAGE: '1'
  })
})

it('hai lần mở đồng thời chỉ launch một lần, tab mới cùng group, đóng tab gỡ đúng map', async () => {
  const create = vi.fn((name: string, env: Env, column: number) => ({
    name, env, column, shellIntegration: { executeCommand: vi.fn() }, show: vi.fn(), sendText: vi.fn(), dispose: vi.fn()
  }))
  type Fake = ReturnType<typeof create>
  let close!: (t: Fake) => void
  const closed = vi.fn()
  const manager = new TerminalManager<Fake>({
    shell: () => 'bash', reuse: () => true, create,
    column: names => names.has('Claude · $(exit)') ? 3 : -2,
    onIntegration: () => ({ dispose() {} }), onEnd: () => ({ dispose() {} }),
    onClose: listener => { close = listener; return { dispose() {} } }
  }, closed, vi.fn())
  const adapter: ProviderAdapter = {
    id: 'claude', isolation: 'isolated', prepareHome: async () => {},
    env: accountEnv, launchArgs: () => ['cli', 'a b'], loginArgs: () => ['cli', 'login'],
    readIdentity: async () => null, detectCli: async () => null, fetchUsage: vi.fn()
  }
  const a = { ...account(), label: '$(exit)' }
  const [one, two] = await Promise.all([manager.open(a, adapter), manager.open(a, adapter)])
  expect(one).toBe(two)
  expect(create).toHaveBeenCalledTimes(1)
  expect(one.sendText).toHaveBeenCalledWith("'cli' 'a b'")
  expect(one.env.CLAUDE_CONFIG_DIR).toBe(a.homeDir)
  const next = await manager.open(a, adapter, { newTab: true })
  expect(next.column).toBe(3)
  expect(manager.owner(next)).toBe(a.id)
  close(next)
  expect(manager.owner(next)).toBeUndefined()
  expect(closed).toHaveBeenCalledTimes(1)
  expect(await manager.open(a, adapter)).toBe(one)
  expect(one.show).toHaveBeenCalledTimes(2)
  expect(one.sendText).toHaveBeenCalledTimes(1)
  manager.dispose()
})

it('đợi đúng terminal, kết thúc login một lần, từ chối sendText cho nu', async () => {
  vi.useFakeTimers()
  const execution = {}
  const executeCommand = vi.fn(() => execution)
  const make = () => ({ name: 'test', show: vi.fn(), dispose: vi.fn(), sendText: vi.fn(),
    shellIntegration: undefined as { executeCommand: typeof executeCommand } | undefined })
  type Fake = ReturnType<typeof make>
  const first = make()
  const second = make()
  let changed!: (t: Fake) => void
  let end!: (t: Fake, e: unknown) => void
  let close!: (t: Fake) => void
  const done = vi.fn()
  const manager = new TerminalManager<Fake>({
    shell: () => 'nu', reuse: () => false, column: () => 2,
    create: vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(second),
    onIntegration: fn => { changed = fn; return { dispose() {} } },
    onEnd: fn => { end = fn; return { dispose() {} } },
    onClose: fn => { close = fn; return { dispose() {} } }
  }, vi.fn(), done)
  const counts: number[] = []
  manager.onDidChange(id => counts.push(manager.terminals(id).length))
  try {
    const opening = manager.create('a', 'test', {}, ['cli', 'login'], true)
    changed(second)
    await vi.advanceTimersByTimeAsync(2999)
    expect(executeCommand).not.toHaveBeenCalled()
    first.shellIntegration = { executeCommand }
    changed(first)
    await opening
    expect(executeCommand).toHaveBeenCalledWith('cli', ['login'])
    end(first, {})
    expect(done).not.toHaveBeenCalled()
    end(first, execution)
    close(first)
    expect(done).toHaveBeenCalledTimes(1)
    expect(counts).toEqual([1, 0])
    const rejected = expect(manager.create('b', 'test', {}, ['cli'])).rejects.toThrow('Shell Integration')
    await vi.advanceTimersByTimeAsync(3000)
    await rejected
    expect(second.sendText).not.toHaveBeenCalled()
  } finally {
    manager.dispose()
    vi.useRealTimers()
  }
})

it.skipIf(process.platform !== 'win32')('round trip PowerShell 5.1, pwsh và cmd qua Node', async () => {
  const { writeFile } = await import('node:fs/promises')
  const script = join(home, 'print argv.cjs')
  await writeFile(script, 'console.log(JSON.stringify(process.argv.slice(2)))')
  for (const shell of ['powershell.exe', 'pwsh.exe', 'cmd.exe']) {
    const args = ["a'b", 'a & b', 'C:\\test\\', '$(exit 8)']
    const command = quoteArgv([process.execPath, script, ...args], shellKind(shell))
    const cmd = shell === 'cmd.exe'
    const output = spawnSync(shell, cmd ? ['/d', '/s', '/c', '"' + command + '"'] :
      ['-NoProfile', '-Command', command], { encoding: 'utf8', windowsVerbatimArguments: cmd, cwd: home })
    expect(JSON.parse(output.stdout)).toEqual(args)
  }
})

it('rời tab login sendText nhiều lần chỉ báo kết thúc một lần', async () => {
  const done = vi.fn()
  const terminal = { name: 'login', show: vi.fn(), dispose: vi.fn(), sendText: vi.fn() }
  const subscribe = () => ({ dispose() {} })
  const manager = new TerminalManager({
    shell: () => 'bash', reuse: () => true, column: () => 2, create: () => terminal,
    onIntegration: subscribe, onClose: subscribe, onEnd: subscribe
  }, vi.fn(), done)
  vi.useFakeTimers()
  try {
    const launch = manager.create('a', 'login', {}, ['cli', 'login'], true)
    await vi.advanceTimersByTimeAsync(3000)
    await launch
    for (let n = 0; n < 5; n++) {
      manager.activeChanged(terminal)
      manager.activeChanged(undefined)
    }
    expect(done).toHaveBeenCalledOnce()
  } finally {
    manager.dispose()
    vi.useRealTimers()
  }
})

it('resume dùng terminal mới, cwd của chat và argv an toàn kể cả khi bật daemon cho ▶', async () => {
  const create = vi.fn(() => ({ name: 'test', show: vi.fn(), sendText: vi.fn(), dispose: vi.fn() }))
  const subscribe = () => ({ dispose() {} })
  const manager = new TerminalManager({
    shell: () => 'bash', reuse: () => true, column: () => 2, create,
    onIntegration: subscribe, onEnd: subscribe, onClose: subscribe
  }, vi.fn(), vi.fn())
  const a = account('test', 'codex')
  const adapter: ProviderAdapter = {
    id: 'codex', isolation: 'isolated', prepareHome: vi.fn(async () => {}),
    env: accountEnv, launchArgs: () => ['codex'], loginArgs: vi.fn(),
    readIdentity: vi.fn(), detectCli: vi.fn(), fetchUsage: vi.fn()
  }
  const resume = (sessionId: string) => manager.open(a, adapter, { resume: { sessionId, cwd: home } })
  vi.useFakeTimers()
  try {
    for (const id of ['', '--help', '..', 'test;echo', 'id\n', '../file', 'x'.repeat(129)]) {
      expect(() => resume(id)).toThrow()
    }
    expect(adapter.prepareHome).not.toHaveBeenCalled()
    for (const id of ['first', 'second.test-1']) {
      const pending = resume(id)
      await vi.advanceTimersByTimeAsync(3000)
      expect((await pending).sendText).toHaveBeenCalledWith("'codex' '--no-daemon' 'resume' '" + id + "'")
    }
    expect(create).toHaveBeenCalledTimes(2)
    expect(create).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ CODEX_HOME: a.homeDir }), 2, home)
  } finally { manager.dispose(); vi.useRealTimers() }
})
