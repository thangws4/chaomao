import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { copyFile, mkdir, mkdtemp, readFile, realpath, utimes, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { AccountStore } from '../../src/core/accountStore'
import { exec } from '../../src/core/exec'
import { ClaudeAdapter } from '../../src/providers/claude/adapter'
import { readCredentials } from '../../src/providers/claude/credentials'
import { parseUsage } from '../../src/providers/claude/usageParser'
import { home, Memory } from './helpers'

vi.mock('../../src/core/exec', async importOriginal => ({
  ...await importOriginal<typeof import('../../src/core/exec')>(), exec: vi.fn()
}))
const signal = new AbortController().signal
const raw = (name: string) => readFileSync(join('test/fixtures', name + '.json'), 'utf8')
const fixture = (name: string) => JSON.parse(raw(name))
const current = () => JSON.stringify({ claudeAiOauth: {
  ...fixture('credentials-expired-synthetic').claudeAiOauth, expiresAt: Date.now() + 60_000, subscriptionType: 'pro'
} })
async function setup() {
  const store = await AccountStore.open(new Memory(), join(home, 'profiles'))
  const account = await store.add('claude', 'test')
  const adapter = new ClaudeAdapter(() => false)
  await adapter.prepareHome(account)
  return { account, adapter, file: join(account.homeDir!, '.credentials.json') }
}

afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks() })

it('mẫu HTTP 200 thật chỉ có hai cửa sổ, bỏ limits và breakdown trùng', () => {
  const result = parseUsage('local', fixture('claude-usage-200'))
  expect(result.status).toBe('ok')
  expect(result.windows.map(w => [w.key, w.usedPercent, w.windowMinutes, w.resetsAt])).toEqual([
    ['five_hour', 26, 300, 1797792000000], ['seven_day', 78, 10080, 1797811200000]
  ])
})

it('đồng nhất độ chính xác quota ACP, giữ utilization nếu trường chi tiết hỏng', () => {
  const usage = parseUsage('local', {
    five_hour: { utilization: 32, utilization_precise: 31.647 },
    seven_day: { utilization: 78, utilization_precise: 77.3 },
    extra_usage: { utilization: 10, utilization_precise: -1 }
  })
  expect(usage.windows.map(w => w.usedPercent)).toEqual([31.6, 77.3, 10])
})

it('mẫu công khai giữ thang 0–100, nhận ISO có và không có phần lẻ', () => {
  const windows = parseUsage('local', fixture('claude-usage-public')).windows
  expect(windows.map(w => [w.key, w.usedPercent])).toEqual([['five_hour', 54], ['seven_day', 31]])
  expect(windows[0].resetsAt).toBe(Date.UTC(2026, 0, 14, 7, 0, 0, 248))
  const other = parseUsage('local', fixture('claude-usage-window-synthetic')).windows
  expect(other.map(w => [w.usedPercent, w.resetsAt])).toEqual([[0, Date.UTC(2026, 1, 8, 12)], [100, undefined]])
})

it('duyệt limits, model và key lạ lồng nhau, bỏ giá trị sai kiểu, schema lạ có giải thích', () => {
  const result = parseUsage('local', {
    cinder_cove: { utilization: 0.25 }, seven_day_opus: { utilization: 21 },
    limits: [null, { new_model: { utilization: 99, resets_at: 'no' } }, { utilization: 0 }],
    extra_usage: { utilization: 17 }, bad: { utilization: '42' }
  })
  expect(result.windows.map(w => w.usedPercent)).toEqual([0.25, 21, 17, 0, 99])
  expect(result.windows.every(w => !w.resetsAt)).toBe(true)
  expect(parseUsage('local', { limits: [{}] })).toMatchObject({ status: 'unavailable', message: expect.any(String) })
})

it.each(['linux', 'win32'] as const)('đọc file %s theo thư mục đã chọn', async platform => {
  const { file, account } = await setup()
  await writeFile(file, raw('credentials-expired-synthetic'))
  const result = await readCredentials(account.homeDir, signal, platform)
  expect(result?.expiresAt).toBe(1600000000000)
})

it('Keychain mặc định không suffix, override dùng NFC giữ slash cuối và đúng user', async () => {
  vi.stubEnv('USER', 'test-user')
  const dir = '/example/e\u0301/'
  const digest = createHash('sha256').update('/example/é/').digest('hex').slice(0, 8)
  for (const [path, suffix] of [[undefined, ''], [dir, '-' + digest]]) {
    vi.mocked(exec).mockResolvedValueOnce({ code: 0, stdout: current(), stderr: '' })
    expect((await readCredentials(path, signal, 'darwin'))?.plan).toBe('pro')
    expect(exec).toHaveBeenLastCalledWith('/usr/bin/security', ['find-generic-password', '-s',
      'Claude Code-credentials' + suffix, '-a', process.env.USER, '-w'], { env: {}, signal, timeoutMs: 5000 })
  }
  vi.mocked(exec).mockResolvedValueOnce({ code: 44, stdout: '', stderr: '' })
  expect(await readCredentials(undefined, signal, 'darwin')).toBeUndefined()
})

it.skipIf(process.platform === 'darwin')('không gửi HTTP khi thiếu hoặc hết hạn cục bộ', async () => {
  const { adapter, account, file } = await setup()
  const request = vi.fn()
  vi.stubGlobal('fetch', request)
  expect((await adapter.fetchUsage(account, signal)).status).toBe('not_signed_in')
  await writeFile(file, raw('credentials-expired-synthetic'))
  expect((await adapter.fetchUsage(account, signal)).status).toBe('token_expired')
  expect(request).not.toHaveBeenCalled()
})

it.skipIf(process.platform === 'darwin').each(['revoked', 'invalid'])('401 %s chỉ thử lại khi bấm tay hoặc đổi mtime', async reason => {
  const { adapter, account, file } = await setup()
  await writeFile(file, current())
  const request = vi.fn(async (_url: string, options: RequestInit) => {
    if (options.method !== 'GET' || !options.signal || options.redirect !== 'error') throw new Error()
    const headers = new Headers(options.headers)
    if (!headers.get('Authorization')?.startsWith('Bearer ') || !headers.has('User-Agent') ||
        headers.get('anthropic-beta') !== 'oauth-2025-04-20') throw new Error()
    return new Response(raw('claude-usage-401-' + reason), { status: 401 })
  })
  vi.stubGlobal('fetch', request)
  for (const manual of [false, false, true, false]) {
    expect((await adapter.fetchUsage(account, signal, manual)).status).toBe('token_expired')
  }
  expect(request).toHaveBeenCalledTimes(2)
  await utimes(file, 1, 1)
  request.mockResolvedValueOnce(new Response(raw('claude-usage-public')))
  expect(await adapter.fetchUsage(account, signal)).toMatchObject({ status: 'ok', plan: 'pro' })
  expect(request).toHaveBeenCalledTimes(3)
})

it.skipIf(process.platform === 'darwin')('429 chuyển Retry-After, lỗi không lộ nội dung, hủy được HTTP', async () => {
  const { adapter, account, file } = await setup()
  await writeFile(file, current())
  const request = vi.fn().mockResolvedValueOnce(new Response('private', { status: 429, headers: { 'Retry-After': '75' } }))
  vi.stubGlobal('fetch', request)
  const failed = await adapter.fetchUsage(account, signal)
  expect(failed).toMatchObject({ status: 'error', retryAfterMs: 75000 })
  expect(JSON.stringify(failed)).not.toContain('private')
  const abort = new AbortController()
  request.mockImplementationOnce((_: string, options: RequestInit) => new Promise((_, reject) => {
    options.signal?.addEventListener('abort', () => reject(new Error()))
    abort.abort()
  }))
  await expect(adapter.fetchUsage(account, abort.signal)).rejects.toThrow()
})

it('status đọc JSON cả khi chưa đăng nhập, gỡ override ở System default', async () => {
  const { adapter, account } = await setup()
  const system = { ...account, isSystemDefault: true, homeDir: undefined }
  vi.mocked(exec).mockResolvedValueOnce({ code: 1, stdout: raw('claude-status-signed-out'), stderr: '' })
  expect(await adapter.readIdentity(system, signal)).toBeNull()
  expect(exec).toHaveBeenLastCalledWith('claude', ['auth', 'status'], expect.objectContaining({
    env: expect.objectContaining({ CLAUDE_CONFIG_DIR: null, CLAUDE_SECURESTORAGE_CONFIG_DIR: null })
  }))
  vi.mocked(exec).mockResolvedValueOnce({ code: 0, stdout: raw('claude-status-signed-in'), stderr: '' })
  expect((await adapter.readIdentity(account, signal))?.plan).toBe('pro')
  expect(adapter.env(account, 'shell').CLAUDE_CONFIG_DIR).toBe(account.homeDir)
})

it.skipIf(process.platform === 'win32')('chỉ link config đã cho phép khi bật chia sẻ', async () => {
  const { account } = await setup()
  const source = join(home, '.claude')
  await mkdir(source, { recursive: true })
  for (const entry of ['settings.json', '.credentials.json', '.claude.json', 'history.jsonl']) await writeFile(join(source, entry), '{}')
  for (const entry of ['skills', 'projects']) await mkdir(join(source, entry))
  await new ClaudeAdapter(() => true).prepareHome(account)
  const dest = account.homeDir!
  expect(await realpath(join(dest, 'settings.json'))).toBe(await realpath(join(source, 'settings.json')))
  expect(await realpath(join(dest, 'skills'))).toBe(await realpath(join(source, 'skills')))
  for (const entry of ['.claude.json', '.credentials.json', 'projects', 'history.jsonl']) {
    await expect(realpath(join(dest, entry))).rejects.toThrow()
  }
})

it.skipIf(process.platform === 'darwin')('script chụp một GET, lọc dữ liệu riêng cả trong mảng và không ghi đè fixture', async () => {
  const root = await mkdtemp(join(home, 'capture-'))
  await mkdir(join(root, 'scripts'))
  await mkdir(join(root, 'test/fixtures'), { recursive: true })
  const file = join(root, 'scripts/capture.mjs')
  await copyFile('scripts/capture-claude-usage.mjs', file)
  await writeFile(join(root, '.credentials.json'), current())
  const prelude = `
    let calls = 0
    global.fetch = async (_, options) => {
      if (++calls !== 1 || options.method !== 'GET' || options.redirect !== 'error') throw new Error()
      return Response.json({ limits: [{ utilization: 42, org: { name: 'private' }, userId: 721,
        email: 'private', token: 'private', resets_at: '2026-01-01T00:00:00Z' }] })
    }
    await import('./scripts/capture.mjs')
  `
  const { spawnSync } = await import('node:child_process')
  const run = () => spawnSync(process.execPath, ['--input-type=module', '-e', prelude], {
    cwd: root, env: { HOME: root, CLAUDE_CONFIG_DIR: root }, encoding: 'utf8'
  })
  const result = run()
  expect(result.status).toBe(0)
  const data = await readFile(join(root, 'test/fixtures/claude-usage-200.json'), 'utf8')
  expect(data + result.stdout + result.stderr).not.toMatch(/private|721/)
  expect(JSON.parse(data).limits[0]).toMatchObject({ utilization: 42, resets_at: '2026-01-01T00:00:00Z' })
  expect(run().status).toBe(1)
})
