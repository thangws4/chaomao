import { readFileSync } from 'node:fs'
import { mkdir, realpath, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { AccountStore } from '../../src/core/accountStore'
import { exec } from '../../src/core/exec'
import { ClaudeAdapter } from '../../src/providers/claude/adapter'
import { home, Memory } from './helpers'

vi.mock('../../src/core/exec', async importOriginal => ({
  ...await importOriginal<typeof import('../../src/core/exec')>(), exec: vi.fn()
}))
const signal = new AbortController().signal
const raw = (name: string) => readFileSync(join('test/fixtures', name + '.json'), 'utf8')
async function setup() {
  const store = await AccountStore.open(new Memory(), join(home, 'profiles'))
  const account = await store.add('claude', 'test')
  const adapter = new ClaudeAdapter(() => false)
  await adapter.prepareHome(account)
  return { account, adapter }
}

afterEach(() => { vi.clearAllMocks() })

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

it('asks only the CLI who is signed in, without reading its token or using the network', async () => {
  const { adapter, account } = await setup()
  const request = vi.spyOn(globalThis, 'fetch')
  await writeFile(join(account.homeDir!, '.credentials.json'), 'not readable as JSON')
  const answer = (code: number, name: string) => vi.mocked(exec).mockResolvedValueOnce({ code, stdout: raw(name), stderr: '' })
  answer(0, 'claude-status-signed-in')
  expect(await adapter.fetchUsage(account, signal)).toMatchObject({ status: 'ok', plan: 'pro', windows: [] })
  answer(1, 'claude-status-signed-out')
  expect((await adapter.fetchUsage(account, signal)).status).toBe('not_signed_in')
  vi.mocked(exec).mockRejectedValueOnce(new Error('ENOENT'))
  expect((await adapter.fetchUsage(account, signal)).status).toBe('cli_missing')
  vi.mocked(exec).mockResolvedValueOnce({ code: 0, stdout: 'private', stderr: '' })
  const failed = await adapter.fetchUsage(account, signal)
  expect(failed.status).toBe('error')
  expect(JSON.stringify(failed)).not.toContain('private')
  expect(request).not.toHaveBeenCalled()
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
