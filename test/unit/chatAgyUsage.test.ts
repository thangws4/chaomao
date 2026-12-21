import { readFileSync } from 'node:fs'
import { expect, it, vi } from 'vitest'
import { account, Memory } from './helpers'
import { UsageService } from '../../src/core/usageService'
import { exec } from '../../src/core/exec'
import { AntigravityAdapter } from '../../src/providers/antigravity/adapter'

vi.mock('../../src/core/exec', async importOriginal => ({
  ...await importOriginal<typeof import('../../src/core/exec')>(), exec: vi.fn()
}))

it('hai tab gộp 30 s, polling v1 giữ backoff sau lỗi và cập nhật cửa sổ đúng tài khoản', async () => {
  vi.useFakeTimers()
  const a = { ...account('local', 'antigravity'), isSystemDefault: true, homeDir: undefined }
  const adapter = new AntigravityAdapter({ isolatedAccounts: () => false, linkHomeEntries: () => [] })
  const ok = { code: 0, stdout: readFileSync('test/fixtures/agy-usage-public.json', 'utf8'), stderr: '' }
  vi.mocked(exec).mockResolvedValueOnce(ok)
    .mockResolvedValueOnce({ code: 1, stdout: '', stderr: '429' }).mockResolvedValue(ok)
  const service = new UsageService({
    state: new Memory(), accounts: () => [a], focused: true, enabled: () => true, intervalMinutes: () => 10,
    fetch: (item, signal) => adapter.fetchUsage(item, signal)
  })
  try {
    const turn = () => service.turnEnded(a.id)
    await vi.advanceTimersByTimeAsync(0)
    expect(service.get(a.id)?.status).toBe('ok')
    turn()
    await vi.advanceTimersByTimeAsync(15_000)
    turn()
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
    turn()
    await vi.advanceTimersByTimeAsync(30_000)
    expect(exec).toHaveBeenCalledTimes(4)
    turn()
    service.setFocused(false)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(exec).toHaveBeenCalledTimes(4)
    turn()
    service.dispose()
    expect(vi.getTimerCount()).toBe(0)
  } finally {
    service.dispose()
    vi.restoreAllMocks()
    vi.useRealTimers()
  }
})
