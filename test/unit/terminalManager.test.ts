import { execFileSync } from 'node:child_process'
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
  expect(quoteArgv(['my cli', "a'b", '"; $(& whoami) | `x', ''], shell))
    .toBe("& 'my cli' 'a''b' '\"; $(& whoami) | `x' ''")
  expect(() => quoteArgv(['exe', '’ ; exit'], shell)).toThrow()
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
    name, env, column, show: vi.fn(), sendText: vi.fn(), dispose: vi.fn()
  }))
  type Fake = ReturnType<typeof create>
  let close!: (t: Fake) => void
  const closed = vi.fn()
  const manager = new TerminalManager<Fake>({
    shell: () => 'bash', reuse: () => true, create,
    column: names => names.has('Claude · $(exit)') ? 3 : -2,
    onClose: listener => { close = listener; return { dispose() {} } }
  }, closed)
  const adapter: ProviderAdapter = {
    id: 'claude', isolation: 'isolated', prepareHome: async () => {},
    env: () => ({}), launchArgs: () => ['cli', 'a b'], loginArgs: () => ['cli', 'login'],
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
