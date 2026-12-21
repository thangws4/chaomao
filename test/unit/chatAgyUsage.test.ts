import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { commands, window } from 'vscode'
import { expect, it, vi } from 'vitest'
import { account, home, Memory } from './helpers'
import { launchSpec } from '../../src/chat/agents'
import { UsageService } from '../../src/core/usageService'
import { exec } from '../../src/core/exec'
import { AntigravityAdapter } from '../../src/providers/antigravity/adapter'

vi.mock('vscode', () => ({
  commands: { executeCommand: vi.fn() },
  window: { get state() { return { focused: true } } },
  workspace: { isTrusted: true, getConfiguration: () => ({ get: () => true }) }
}))
vi.mock('../../src/core/exec', async importOriginal => ({
  ...await importOriginal<typeof import('../../src/core/exec')>(), exec: vi.fn()
}))

it('hai tab gộp 30 s, polling v1 giữ backoff sau lỗi và cập nhật cửa sổ đúng tài khoản', async () => {
  vi.useFakeTimers()
  const a = { ...account('local', 'antigravity'), isSystemDefault: true, homeDir: undefined }
  const adapter = new AntigravityAdapter({ isolatedAccounts: () => false, linkHomeEntries: () => [] })
  vi.spyOn(adapter, 'detectCli').mockResolvedValue({ path: join(home, 'agy'), version: '1.6.1' })
  const ok = { code: 0, stdout: readFileSync('test/fixtures/agy-usage-public.json', 'utf8'), stderr: '' }
  vi.mocked(exec).mockResolvedValueOnce(ok)
    .mockResolvedValueOnce({ code: 1, stdout: '', stderr: '429' }).mockResolvedValue(ok)
  const service = new UsageService({
    state: new Memory(), accounts: () => [a], focused: true, enabled: () => true, intervalMinutes: () => 10,
    fetch: (item, signal) => adapter.fetchUsage(item, signal)
  })
  vi.mocked(commands.executeCommand).mockImplementation(async (command, id) => {
    if (command !== 'agentAccounts.refresh' || id !== a.id) throw Error('Unexpected command')
    await service.refresh(id)
  })
  const open = async () => {
    const launch = await launchSpec(home, a, adapter, new AbortController().signal)
    return () => launch!.observe!({ type: 'turn', result: { stopReason: 'end_turn' } },
      { put: vi.fn(), usage: vi.fn(), header: vi.fn(), login: vi.fn(), fail: vi.fn() })
  }
  try {
    const turn = await open()
    const other = await open()
    await vi.advanceTimersByTimeAsync(0)
    expect(service.get(a.id)?.status).toBe('ok')
    turn()
    await vi.advanceTimersByTimeAsync(15_000)
    other()
    await vi.advanceTimersByTimeAsync(29_999)
    expect(exec).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(exec).toHaveBeenLastCalledWith('agy', ['usage', '--json'], expect.any(Object))
    expect(service.get(a.id)?.status).toBe('error')
    turn()
    await vi.advanceTimersByTimeAsync(59_999)
    expect(exec).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1)
    expect(exec).toHaveBeenCalledTimes(3)
    expect(service.get(a.id)?.windows[2].usedPercent).toBe(50)
    other()
    await vi.advanceTimersByTimeAsync(30_000)
    expect(exec).toHaveBeenCalledTimes(4)
    turn()
    vi.spyOn(window, 'state', 'get').mockReturnValue({ focused: false, active: false })
    await vi.advanceTimersByTimeAsync(30_000)
    expect(exec).toHaveBeenCalledTimes(4)
    other()
    await adapter.beforeRemove(a, new AbortController().signal)
    service.dispose()
    expect(vi.getTimerCount()).toBe(0)
  } finally {
    service.dispose()
    vi.restoreAllMocks()
    vi.useRealTimers()
  }
})
