import { readFileSync } from 'node:fs'
import { lstat, mkdir, realpath, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { afterEach, expect, it, vi } from 'vitest'
import { AccountStore } from '../../src/core/accountStore'
import { processEnv } from '../../src/core/env'
import { exec } from '../../src/core/exec'
import { quoteArgv } from '../../src/core/terminalManager'
import { AntigravityAdapter } from '../../src/providers/antigravity/adapter'
import { parseResult, parseUsage } from '../../src/providers/antigravity/usageParser'
import { Memory, home } from './helpers'

vi.mock('../../src/core/exec', async importOriginal => ({
  ...await importOriginal<typeof import('../../src/core/exec')>(), exec: vi.fn()
}))
const signal = new AbortController().signal
const raw = (name: string) => readFileSync(join('test/fixtures', 'agy-usage-' + name), 'utf8')
const failure = (stderr: string) => parseResult('local', { code: 1, stdout: '', stderr })
const posix = process.platform !== 'win32'
afterEach(() => { vi.clearAllMocks() })

async function setup(enabled: boolean) {
  const store = await AccountStore.open(new Memory(), join(home, "profiles ' $(false)"))
  const account = await store.add('antigravity', 'test')
  const system = await store.add('antigravity', 'system', true)
  const entries = ['.gitconfig', '.config/git']
  const adapter = new AntigravityAdapter({ isolatedAccounts: () => enabled, linkHomeEntries: () => entries })
  return { account, system, adapter, entries }
}

it('usage công khai giữ nhóm và thời lượng, quy đổi phần còn lại và bỏ sentinel', () => {
  const { windows, status } = parseResult('local', { code: 0, stderr: '', stdout: raw('public.json') })
  expect(status).toBe('ok')
  expect(windows.map(w => w.windowMinutes)).toEqual([10080, 300, 10080, 300])
  expect(windows[0].usedPercent).toBeCloseTo(99.992308, 5)
  expect(windows[1].usedPercent).toBeCloseTo(0.02014, 4)
  expect(windows[0].resetsAt).toBe(Date.UTC(2026, 11, 8, 6, 3, 51))
  expect(windows[2]).toMatchObject({ label: 'Claude and GPT models', usedPercent: 50 })
  expect(windows[3].usedPercent).toBe(0)
  expect(windows[3].resetsAt).toBeUndefined()
  expect(new Set(windows.map(w => w.key)).size).toBe(4)
})

it('không bịa % khi thiếu fraction, chỉ có số lượng hoặc disabled', () => {
  const data = JSON.parse(raw('buckets-synthetic.json'))
  const result = parseUsage('local', data)
  expect(result.windows.map(w => [w.remainingAmount, w.usedPercent, w.disabled])).toEqual([
    [3, undefined, false], [undefined, undefined, false], [undefined, undefined, true], [undefined, 100, false]
  ])
  data.command.data.groups[1].buckets = [-1, 2, '0.2', null, Infinity].map(remaining_fraction =>
    ({ remaining_fraction, remaining_amount: 0, reset_time: '2026' }))
  const invalid = parseUsage('local', data).windows
  expect(invalid).toHaveLength(5)
  expect(invalid.every(w => !w.resetsAt && w.usedPercent === undefined && w.remainingAmount === 0)).toBe(true)
  data.command.name = 'other'
  expect(parseUsage('local', data).status).toBe('unavailable')
})

it('phân loại stderr trước JSON, ưu tiên eligibility và API key hơn gợi ý sign in', () => {
  for (const file of ['not-eligible.txt', 'not-eligible-synthetic.txt']) {
    const result = failure(raw(file) + ' Run /logout to sign in with another account.')
    expect(result.status).toBe('not_eligible')
    expect(JSON.stringify(result)).not.toMatch(/https|logout/)
  }
  expect(failure(raw('not-signed-in.txt')).status).toBe('not_signed_in')
  expect(failure('Gemini API key mode, please sign in').status).toBe('unavailable')
  const other = failure('network https://invalid.test/?private')
  expect(other.status).toBe('error')
  expect(JSON.stringify(other)).not.toContain('private')
})

it('M2 tắt chặn cả account cũ nhưng cho phép đọc System default, không dừng daemon mặc định', async () => {
  const { account, system, adapter } = await setup(false)
  expect(() => adapter.loginArgs(account)).toThrow()
  await expect(adapter.prepareHome(account)).rejects.toThrow()
  expect((await adapter.fetchUsage(account, signal)).status).toBe('unavailable')
  await adapter.beforeRemove(system, signal)
  expect(exec).not.toHaveBeenCalled()
  vi.mocked(exec).mockResolvedValueOnce({ code: 1, stdout: '', stderr: raw('not-eligible.txt') })
  expect((await adapter.fetchUsage(system, signal)).status).toBe('not_eligible')
  expect(adapter.launchArgs(system)).toEqual(['agy'])
  expect(exec).toHaveBeenCalledWith('agy', ['usage', '--json'], { signal, timeoutMs: 15000, env: adapter.env(system, 'process') })
  expect(adapter.env(system, 'process')).not.toHaveProperty('HOME')
})

it.skipIf(!posix)('argv agy qua shell thật chỉ đổi HOME và XDG của tiến trình con, server stop cùng env', async () => {
  const { account, adapter } = await setup(true)
  const bin = join(home, 'bin')
  await mkdir(bin)
  await writeFile(join(bin, 'agy'), '#!/bin/sh\nprintf "%s\\n" "$HOME" "$XDG_CONFIG_HOME" "$AGY_CLI_FORCE_FILE_TOKEN_STORAGE" "$1"\n', { mode: 0o700 })
  const argv = adapter.loginArgs(account)
  const result = spawnSync('/bin/sh', ['-c', quoteArgv(argv, 'posix') + '; printf "%s" "$HOME"'], {
    env: processEnv(adapter.env(account, 'shell'), { HOME: home, PATH: bin + ':/usr/bin:/bin' }), cwd: home, encoding: 'utf8'
  })
  expect(result.stdout.split('\n')).toEqual([account.homeDir, join(account.homeDir!, '.config'), '1', 'login', home])
  vi.mocked(exec).mockResolvedValueOnce({ code: 0, stdout: raw('public.json'), stderr: '' })
    .mockResolvedValueOnce({ code: 0, stdout: '', stderr: '' })
  expect((await adapter.fetchUsage(account, signal)).windows).toHaveLength(4)
  await adapter.beforeRemove(account, signal)
  const env = adapter.env(account, 'process')
  expect(exec).toHaveBeenNthCalledWith(1, 'agy', ['usage', '--json'], { env, signal, timeoutMs: 15000 })
  expect(exec).toHaveBeenNthCalledWith(2, 'agy', ['server', 'stop'], { env, signal })
})

it.skipIf(!posix)('Git mặc định, SSH chỉ khi bật và không link credential dù cấu hình sai', async () => {
  const { account, adapter, entries } = await setup(true)
  const dest = account.homeDir!
  await writeFile(join(home, '.gitconfig'), 'config')
  await mkdir(join(home, '.config/git'), { recursive: true })
  await mkdir(join(home, '.ssh'))
  entries.push('.gemini')
  await adapter.prepareHome(account)
  for (const path of entries.slice(0, 2)) {
    expect(await realpath(join(dest, path))).toBe(await realpath(join(home, path)))
  }
  await expect(lstat(join(dest, '.ssh'))).rejects.toThrow()
  entries.push('.ssh')
  await adapter.prepareHome(account)
  expect((await lstat(join(dest, '.ssh'))).isSymbolicLink()).toBe(true)
  entries.pop()
  await adapter.prepareHome(account)
  await expect(lstat(join(dest, '.ssh'))).rejects.toThrow()
  const secret = join(home, 'antigravity-oauth-token')
  await writeFile(secret, '')
  const { linkConfig } = await import('../../src/core/paths')
  const source = join(home, 'unsafe')
  await mkdir(source)
  await symlink(secret, join(source, '.gitconfig'))
  await expect(linkConfig('antigravity', source, dest, '.gitconfig')).rejects.toThrow()
})

it.skipIf(!posix)('không chia sẻ SSH gián tiếp qua liên kết cấu hình Git', async () => {
  const { linkConfig } = await import('../../src/core/paths')
  const base = join(home, 'no-ssh')
  await mkdir(join(base, '.ssh'), { recursive: true })
  await mkdir(join(base, '.config'))
  await symlink(join(base, '.ssh'), join(base, '.config/git'))
  await expect(linkConfig('antigravity', base, join(base, 'isolated'), '.config/git')).rejects.toThrow()
})

it('agy không có quota và sentinel lệch một giây', () => {
  expect(failure('no quota summary is available for this account').status).toBe('unavailable')
  const data = JSON.parse(raw('public.json'))
  data.command.data.groups[0].buckets[0].reset_time = '1970-01-01T00:00:01Z'
  expect(parseUsage('local', data).windows[0].resetsAt).toBeUndefined()
})

it('server stop báo không chạy qua stdout', async () => {
  const { account, adapter } = await setup(false)
  await mkdir(account.homeDir!, { recursive: true })
  vi.mocked(exec).mockResolvedValueOnce({ code: 1, stderr: '', stdout: 'Shared CLI server is not running.' })
  await expect(adapter.beforeRemove(account, signal)).resolves.toBeUndefined()
})
