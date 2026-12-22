import { afterEach, expect, it, vi } from 'vitest'
import { LiveUsage } from '../../src/chat/liveUsage'

vi.mock('vscode', () => ({ l10n: { t: (s: string) => s } }))

afterEach(() => vi.restoreAllMocks())

it('orders saved and incoming limits by length, keeping model limits in order after the general week', () => {
  const live = new LiveUsage()
  const week = { key: 'seven_day', label: '', windowMinutes: 10080 }
  const sonnet = { ...week, key: 'seven_day_sonnet', label: 'sonnet' }
  const opus = { ...week, key: 'seven_day_opus', label: 'opus' }
  const five = { key: 'five_hour', label: '', windowMinutes: 300 }
  const extra = { key: 'extra_usage', label: 'extra usage' }
  const saved = { accountId: 'a', status: 'ok' as const, fetchedAt: 1, windows: [extra, sonnet, week, five] }
  expect(live.snapshot('a', saved)?.windows).toEqual([five, week, sonnet, extra])
  live.report('a', { windows: [opus] })
  expect(live.snapshot('a', saved)?.windows).toEqual([five, week, sonnet, opus, extra])
})

it('tier agy không tạo lần đọc giả, giữ lỗi và còn sau polling v1', () => {
  const live = new LiveUsage()
  live.report('a', { plan: 'Starter' })
  expect(live.snapshot('a')).toBeUndefined()
  expect(live.plan('a')).toBe('Starter')
  const poll = { accountId: 'a', status: 'error' as const, fetchedAt: 1, message: '429', windows: [] }
  expect(live.snapshot('a', poll)).toEqual({ ...poll, plan: 'Starter' })
  expect(live.snapshot('a', { ...poll, status: 'ok', fetchedAt: Date.now() + 1 })).toMatchObject({ plan: 'Starter' })
  live.delete('a')
  expect(live.plan('a')).toBeUndefined()
})

it('gói mới không kéo dài tuổi cửa sổ ACP và không khôi phục hạn mức đã reset từ cache', () => {
  const now = vi.spyOn(Date, 'now').mockReturnValue(10)
  const live = new LiveUsage()
  const expired = { key: 'five_hour', label: '', resetsAt: 12, usedPercent: 100 }
  const week = { key: 'seven_day', label: '', resetsAt: 30, usedPercent: 33 }
  const poll = { accountId: 'a', status: 'ok' as const, fetchedAt: 8, windows: [expired, week] }
  live.report('a', { windows: [expired] })
  now.mockReturnValue(11)
  live.report('a', { plan: 'Pro' })
  expect(live.snapshot('a', poll)).toMatchObject({ fetchedAt: 10, windows: [expired, week] })
  now.mockReturnValue(12)
  expect(live.snapshot('a', poll)).toMatchObject({ windows: [week] })
  live.report('a', { windows: [{ ...expired, resetsAt: 20, usedPercent: 1 }] })
  expect(live.snapshot('a', poll)?.windows).toContainEqual(expect.objectContaining({ usedPercent: 1 }))
})
