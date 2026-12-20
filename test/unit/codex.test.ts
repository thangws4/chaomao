import { windowLabel } from '../../webview/format'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { processEnv } from '../../src/core/env'
import { AccountStore } from '../../src/core/accountStore'
import { CodexAdapter } from '../../src/providers/codex/adapter'
import { failure, parseUsage, rpcError } from '../../src/providers/codex/usageParser'
import type { GetAccountRateLimitsResponse } from '../../src/providers/codex/protocol/v2/GetAccountRateLimitsResponse'
import { account, home, Memory } from './helpers'

function fixture(name: string): { result: GetAccountRateLimitsResponse, error: { code: number, message: string } } {
  return JSON.parse(readFileSync(join('test/fixtures', 'codex-ratelimits' + name + '.json'), 'utf8'))
}

it('Codex giữ % đã dùng, đổi giây sang ms, không lặp bucket chính hoặc sao chép định danh', () => {
  const result = fixture('').result
  const usage = parseUsage('local', result)
  expect(usage.windows).toEqual([
    { key: 'codex:primary', label: '', usedPercent: 16, windowMinutes: 300, resetsAt: 1797774679000 },
    { key: 'codex:secondary', label: '', usedPercent: 2, windowMinutes: 10080, resetsAt: 1798361479000 }
  ])
  expect(usage).toMatchObject({ plan: 'team', status: 'ok', accountId: 'local' })
  expect(JSON.stringify(usage)).not.toContain('<redacted>')
  result.rateLimitsByLimitId = null
  expect(parseUsage('local', result).windows).toEqual(usage.windows)
})

it('nhiều limitId, thiếu reset và duration, credits theo bucket chính', () => {
  const result = fixture('-multi-synthetic').result
  const usage = parseUsage('local', result)
  expect(usage.windows.map(w => [w.key, w.usedPercent, w.resetsAt, w.windowMinutes])).toEqual([
    ['codex:primary', 16, undefined, 300], ['other:secondary', 100, undefined, undefined]
  ])
  expect(usage.credits?.unlimited).toBe(true)
  result.rateLimits = result.rateLimitsByLimitId!.other!
  result.rateLimitsByLimitId = {}
  expect(parseUsage('local', result).credits).toEqual({ balance: '4.25', unlimited: false })
  result.rateLimits.secondary!.usedPercent = -1
  expect(parseUsage('local', result).status).toBe('unavailable')
})

it('phân biệt lỗi RPC, mất mạng, hết hạn và CLI thiếu', () => {
  expect(rpcError(fixture('-not-signed-in').error).status).toBe('not_signed_in')
  expect(rpcError(fixture('-offline-synthetic').error).status).toBe('error')
  expect(rpcError({ code: -32600, message: 'bad request' }).status).toBe('error')
  expect(rpcError({ message: 'failed to refresh token while getting account: error sending request' }).status).toBe('error')
  expect(rpcError({ code: -32603, message: 'access token expired' }).status).toBe('token_expired')
  expect(failure('local', new Error('ENOENT')).status).toBe('cli_missing')
})

it('System default gỡ override cho cả shell và process, account riêng mirror trước mỗi lần mở', async () => {
  const store = await AccountStore.open(new Memory(), join(home, 'profiles'))
  const system = await store.add('codex', 'system', true)
  const isolated = await store.add('codex', 'isolated')
  const warn = vi.fn()
  const adapter = new CodexAdapter(warn)
  const base = { CODEX_HOME: 'override', CLAUDE_CONFIG_DIR: 'override', CODEX_ACCESS_TOKEN: 'override', OPENAI_API_KEY: 'override' }
  for (const target of ['shell', 'process'] as const) {
    expect(processEnv(adapter.env(system, target), base)).toEqual({})
    expect(processEnv(adapter.env(isolated, target), base)).toEqual({ CODEX_HOME: isolated.homeDir })
  }
  const source = join(home, '.codex')
  await mkdir(source, { recursive: true })
  await adapter.prepareHome(system)
  await adapter.prepareHome(isolated)
  expect(warn).not.toHaveBeenCalled()
  for (const data of ['first', 'second', '']) {
    await writeFile(join(source, 'config.toml'), data)
    await adapter.prepareHome(isolated)
    expect(await readFile(join(isolated.homeDir!, 'config.toml'), 'utf8')).toBe(data || 'second')
  }
  expect(warn).toHaveBeenCalledTimes(1)
})

it('CLI thiếu trả cli_missing kể cả với System default', async () => {
  const adapter = new CodexAdapter(vi.fn())
  vi.stubEnv('PATH', home)
  const signal = new AbortController().signal
  expect(await adapter.detectCli(signal)).toBeNull()
  const usage = await adapter.fetchUsage({ ...account('c', 'codex'), isSystemDefault: true }, signal)
  expect(usage.status).toBe('cli_missing')
})

it.skipIf(process.platform === 'win32')('CLI thử nghiệm qua pipe nhận đúng home, đọc identity và phân biệt chưa đăng nhập', async () => {
  const bin = join(home, 'bin')
  await mkdir(bin)
  const file = join(bin, 'codex')
  await writeFile(file, '#!' + process.execPath + '\n' + `
    if (process.env.CLAUDE_CONFIG_DIR || process.env.OPENAI_API_KEY) process.exit(2)
    if (process.argv[2] === '--version') {
      if (process.env.CODEX_HOME) process.exit(3)
      console.log('codex-cli 0.179.0')
    } else {
      if (process.argv.slice(2).join(' ') !== 'app-server') process.exit(4)
      require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
        const { id, params } = JSON.parse(line)
        if (id === 1) console.log(JSON.stringify({ id, result: {} }))
        if (id === 2 && params.refreshToken === false) {
          const name = process.env.CODEX_HOME ? 'chatgpt-synthetic' : 'null'
          console.log(JSON.stringify(JSON.parse(require('node:fs').readFileSync('test/fixtures/codex-account-' + name + '.json'))))
        }
      })
    }
  `, { mode: 0o700 })
  vi.stubEnv('PATH', bin)
  vi.stubEnv('CODEX_HOME', join(home, 'inherited'))
  vi.stubEnv('CLAUDE_CONFIG_DIR', join(home, 'inherited'))
  vi.stubEnv('OPENAI_API_KEY', 'inherited')
  const store = await AccountStore.open(new Memory(), join(home, 'isolated'))
  const isolated = await store.add('codex', 'isolated')
  const system = await store.add('codex', 'default', true)
  const adapter = new CodexAdapter(vi.fn())
  const signal = new AbortController().signal
  expect(await adapter.detectCli(signal)).toEqual({ path: file, version: '0.179.0' })
  expect((await adapter.readIdentity(isolated, signal))?.plan).toBe('team')
  expect((await adapter.fetchUsage(system, signal)).status).toBe('not_signed_in')
})

it('giữ cửa sổ vượt trần và dịch thời lượng cạnh tên hạn mức an toàn', () => {
  const data = fixture('-multi-synthetic').result
  const bucket = data.rateLimitsByLimitId!.other!
  bucket.limitName = 'Other Models'
  bucket.secondary!.usedPercent = 104
  const windows = parseUsage('local', data).windows
  expect(windows[1].usedPercent).toBe(100)
  expect(windows.map(w => windowLabel(w, {
    week: 'Week', hours: 'hours', minutes: 'min', primary: 'Primary', secondary: 'Secondary'
  }))).toEqual(['5 hours', 'Other Models · Secondary'])
  bucket.limitName = 'bad\nname'
  expect(parseUsage('local', data).windows[1].label).toBe('other')
})

it('phiên Codex bị thu hồi, đã dùng hoặc thiếu refresh token', () => {
  const messages: string[] = JSON.parse(readFileSync('test/fixtures/codex-refresh-errors-synthetic.json', 'utf8'))
  for (const message of messages) expect(rpcError({ code: -32603, message }).status).toBe('token_expired')
})
