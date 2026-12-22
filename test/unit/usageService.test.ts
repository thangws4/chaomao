import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { UsageService } from '../../src/core/usageService'
import type { Account, UsageSnapshot } from '../../src/core/types'
import { Memory, account } from './helpers'

const minute = 60_000
const advance = (ms = 0) => vi.advanceTimersByTimeAsync(ms)
const ok = (a: Account): UsageSnapshot => ({
  accountId: a.id, status: 'ok', windows: [], fetchedAt: Date.now()
})
const services: UsageService[] = []
function start(options: Partial<ConstructorParameters<typeof UsageService>[0]> = {}) {
  const service = new UsageService({
    accounts: () => [account()], state: new Memory(), enabled: () => true,
    intervalMinutes: () => 10, focused: true, fetch: async a => ok(a), ...options
  })
  services.push(service)
  return service
}

beforeEach(() => { vi.useFakeTimers({ now: 1_000_000 }) })
afterEach(() => {
  for (const service of services.splice(0)) service.dispose()
  vi.useRealTimers()
})

it('chỉ poll khi focus, tối thiểu ba phút, làm mới nếu mất focus hơn năm phút', async () => {
  const fetch = vi.fn(async (a: Account) => ok(a))
  let interval = 1
  const s = start({ fetch, intervalMinutes: () => interval, focused: false })
  await advance(minute * 20)
  expect(fetch).not.toHaveBeenCalled()
  s.setFocused(true)
  await advance(minute * 3 - 1)
  expect(fetch).toHaveBeenCalledTimes(1)
  await advance(1)
  interval = 10
  s.setFocused(false)
  await advance(minute * 6)
  expect(fetch).toHaveBeenCalledTimes(2)
  s.setFocused(true)
  await advance()
  expect(fetch).toHaveBeenCalledTimes(3)
  s.dispose()
  await advance(minute * 20)
  expect(fetch).toHaveBeenCalledTimes(3)
})

it('429 backoff 1→30 theo từng account, refresh tay bỏ qua và thành công xóa backoff', async () => {
  let fail = true
  const calls: string[] = []
  const s = start({
    accounts: () => [account(), account('b')],
    fetch: async a => {
      calls.push(a.id)
      if (fail && a.id === 'a') throw new Error('429')
      return ok(a)
    }
  })
  await advance()
  for (const delay of [1, 2, 4, 8, 16, 30, 30]) {
    const count = calls.filter(c => c === 'a').length
    await advance(delay * minute - 1)
    expect(calls.filter(c => c === 'a')).toHaveLength(count)
    await advance(1)
    expect(calls.filter(c => c === 'a')).toHaveLength(count + 1)
  }
  expect(calls.filter(c => c === 'b')).toHaveLength(10)
  fail = false
  await s.refresh('a')
  expect(s.get('a')?.status).toBe('ok')
  fail = true
  await advance(10 * minute)
  expect(s.get('a')?.status).toBe('error')
  fail = false
  await advance(minute)
  expect(s.get('a')?.status).toBe('ok')
})

it('hàng đợi giới hạn hai request, gộp refresh trùng và tiếp tục sau timeout', async () => {
  const signals: AbortSignal[] = []
  const s = start({
    accounts: () => ['a','b','c'].map(id => account(id)),
    fetch: (a, signal) => {
      signals.push(signal)
      return a.id === 'c' ? Promise.resolve(ok(a)) : new Promise(() => {})
    }
  })
  const pending = s.refresh()
  await advance(14999)
  expect(signals).toHaveLength(2)
  await advance(1)
  await pending
  expect(signals).toHaveLength(3)
  expect(signals.map(signal => signal.aborted)).toEqual([true, true, false])
  expect(s.get('c')?.status).toBe('ok')
})

it('không chạy thêm poll trong hàng đợi khi mất focus, hủy request lúc dispose', async () => {
  const signals: AbortSignal[] = []
  const s = start({
    accounts: () => ['a','b','c'].map(id => account(id)),
    fetch: (a, signal) => {
      signals.push(signal)
      return a.id === 'a' ? Promise.resolve(ok(a)) : new Promise(() => {})
    }
  })
  s.setFocused(false)
  await advance()
  expect(signals).toHaveLength(2)
  s.dispose()
  await advance()
  expect(signals[1].aborted).toBe(true)
  expect(vi.getTimerCount()).toBe(0)
})

it('cache và event, mỗi mốc reset chỉ refresh một lần dù API trả dữ liệu cũ hoặc mở lại', async () => {
  const state = new Memory()
  const now = Date.now()
  const fetch = vi.fn(async (a: Account) => ({
    ...ok(a), windows: [0, now + minute, now + minute, now + 2 * minute].map((resetsAt, i) =>
      ({ key: String(i), label: 'Quota', resetsAt }))
  }))
  const s = start({ state, fetch })
  const changed = vi.fn()
  const listener = s.onDidChange(changed)
  await advance(minute - 1)
  expect(changed).toHaveBeenCalledTimes(1)
  await advance(1)
  expect(changed).toHaveBeenCalledTimes(3)
  listener.dispose()
  await advance(minute)
  expect(fetch).toHaveBeenCalledTimes(3)
  expect(changed).toHaveBeenCalledTimes(3)
  s.dispose()
  const restored = start({ state, fetch })
  expect(restored.get('a')?.fetchedAt).toBe(now + 2 * minute)
  await advance(minute)
  expect(fetch).toHaveBeenCalledTimes(3)
})

it('bỏ qua provider tắt poll, cho refresh tay, đợi ba giây sau đóng terminal', async () => {
  const fetch = vi.fn(async (a: Account) => ok(a))
  let enabled = false
  const s = start({ fetch, enabled: () => enabled })
  await advance(minute * 12)
  expect(fetch).not.toHaveBeenCalled()
  await s.refresh()
  enabled = true
  s.terminalClosed('a')
  await advance(2999)
  expect(fetch).toHaveBeenCalledTimes(1)
  await advance(1)
  expect(fetch).toHaveBeenCalledTimes(2)
})

it('snapshot cũ không tạo vòng poll và cache chỉ giữ các trường đã cho phép', async () => {
  const state = new Memory()
  const fetch = vi.fn(async (a: Account) => ({
    ...ok(a), fetchedAt: 1, message: 'Bearer hidden', extra: 'private',
    windows: [{ key: 'weekly', label: 'Week', extra: 'private' }],
    credits: { balance: '2', extra: 'private' }
  }))
  const s = start({ state, fetch })
  await advance(minute)
  expect(s.isStale('a')).toBe(true)
  expect(fetch).toHaveBeenCalledTimes(1)
  const persisted = JSON.stringify([...state.data.values()])
  expect(persisted).toContain('weekly')
  expect(persisted).not.toMatch(/private|hidden/)
})

it('reset qua khi mất focus chỉ được xử lý một lần khi focus lại', async () => {
  const deadline = Date.now() + 100
  const fetch = vi.fn(async (a: Account) => ({
    ...ok(a), windows: [{ key: 'daily', label: 'Day', resetsAt: deadline }]
  }))
  const s = start({ fetch })
  await advance()
  s.setFocused(false)
  await advance(200)
  expect(fetch).toHaveBeenCalledTimes(1)
  s.setFocused(true)
  await advance(minute)
  expect(fetch).toHaveBeenCalledTimes(2)
})

it('ok rồi 429 và lỗi trả về vẫn giữ windows, credits và thời điểm thành công', async () => {
  const onError = vi.fn()
  const snapshot = { ...ok(account()), windows: [{ key: '5h', label: '5h', usedPercent: 40 }], credits: { balance: '3' } }
  const fetch = vi.fn().mockResolvedValueOnce(snapshot).mockRejectedValueOnce(new Error('HTTP 429 Bearer hidden'))
    .mockResolvedValueOnce({ ...ok(account()), status: 'error', message: 'offline' })
  const s = start({ fetch, onError })
  await advance(100)
  await s.refresh()
  expect(s.get('a')).toMatchObject({ ...snapshot, status: 'error', message: 'HTTP 429 Bearer [redacted]' })
  expect(onError).toHaveBeenCalledWith('HTTP 429 Bearer [redacted]')
  await advance(minute)
  expect(s.get('a')).toMatchObject({ ...snapshot, status: 'error', message: 'offline' })
})

it('mốc quá hạn trôi theo đồng hồ không tạo vòng fetch mỗi 5ms', async () => {
  const fetch = vi.fn(async (a: Account) => {
    await new Promise(resolve => setTimeout(resolve, 5))
    return { ...ok(a), windows: [{ key: '5h', label: '5h', resetsAt: Date.now() - 1000 }] }
  })
  start({ fetch })
  await advance(1000)
  expect(fetch).toHaveBeenCalledTimes(1)
  await advance(2 * minute)
  expect(fetch).toHaveBeenCalledTimes(1)
})

it('reset trong lúc fetch được kiểm lại sau một phút, có event loading', async () => {
  const deadline = Date.now() + 2
  const fetch = vi.fn(async (a: Account) => {
    await new Promise(resolve => setTimeout(resolve, 5))
    return { ...ok(a), windows: [{ key: '5h', label: '5h', resetsAt: deadline }] }
  })
  const s = start({ fetch, focused: false })
  const states: boolean[] = []
  s.onDidChange(() => states.push(s.isLoading('a')))
  s.setFocused(true)
  await advance(minute + 4)
  expect(fetch).toHaveBeenCalledTimes(1)
  await advance(2 * minute)
  expect(states).toEqual([true, false, true, false])
})

it('bỏ cache sai shape và chỉ giữ từng snapshot còn hợp lệ', async () => {
  const state = new Memory()
  const onCacheError = vi.fn()
  for (const saved of [{ broken: true }, [null, { checkedAt: 1, snapshot: { ...ok(account()), windows: [null] } },
    { checkedAt: Date.now(), snapshot: ok(account()) }]]) {
    await state.update('agentAccounts.usage.v1', saved)
    const s = start({ state, onCacheError, focused: false })
    expect(s.get('a')?.status).toBe(Array.isArray(saved) ? 'ok' : undefined)
  }
  expect(onCacheError).toHaveBeenCalledTimes(2)
})

it('displays current-locale status for restored errors until the next refresh', async () => {
  const state = new Memory()
  const key = 'agentAccounts.usage.v1'
  const saved = { ...ok(account()), status: 'unavailable', message: 'Không đọc được hạn mức Antigravity.',
    windows: [{ key: 'weekly', label: 'Week', usedPercent: 50 }] }
  await state.update(key, [{ checkedAt: Date.now(), snapshot: saved }])
  const s = start({
    state, focused: false, accounts: () => [account(), account('b')],
    fetch: async a => ({ ...ok(a), status: 'unavailable', message: 'Could not read usage.' })
  })

  expect(s.get('a')).toMatchObject({ status: 'unavailable', windows: saved.windows })
  expect(s.get('a')?.message).toBeUndefined()
  await s.refresh('b')
  expect(state.get(key)).toContainEqual(expect.objectContaining({ snapshot: expect.objectContaining(saved) }))
  await s.refresh('a')
  expect(s.get('a')?.message).toBe('Could not read usage.')
})

it('xóa chờ dọn request đã abort, ngăn refresh và giữ cache nếu xóa thất bại', async () => {
  let removing = false
  let stopped = false
  const fetch = vi.fn(async (a: Account, signal: AbortSignal) => {
    if (fetch.mock.calls.length > 1) await new Promise<void>(resolve => {
      signal.addEventListener('abort', () => setTimeout(() => { stopped = true; resolve() }, 400))
    })
    return ok(a)
  })
  const s = start({ fetch, removing: () => removing })
  await advance()
  const cached = s.get('a')
  void s.refresh()
  removing = true
  const done = s.cancel('a').then(() => expect(stopped).toBe(true))
  s.terminalClosed('a')
  await advance(400)
  await done
  await s.refresh()
  expect(fetch).toHaveBeenCalledTimes(2)
  removing = false
  s.schedule()
  expect(s.get('a')).toEqual(cached)
})

it('login xong trong trình duyệt cập nhật ngay khi quay lại dù vừa kiểm tra trước đó', async () => {
  const fetch = vi.fn(async (a: Account) => ok(a))
    .mockResolvedValueOnce({ ...ok(account()), status: 'not_signed_in' })
  const s = start({ fetch })
  await advance()
  expect(s.get('a')?.status).toBe('not_signed_in')
  s.setFocused(false)
  await advance(2 * minute)
  s.afterLogin('a')
  await advance(minute)
  expect(fetch).toHaveBeenCalledTimes(1)
  s.setFocused(true)
  await advance()
  expect(s.get('a')?.status).toBe('ok')
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(fetch).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), false)
})

it('tắt poll vẫn kiểm tra một lần sau login, chờ cả focus và backoff', async () => {
  const fetch = vi.fn(async (a: Account) => ok(a))
    .mockResolvedValueOnce({ ...ok(account()), status: 'error' })
  const s = start({ fetch, enabled: () => false, focused: false })
  await s.refresh('a')
  s.afterLogin('a')
  await advance(minute / 2)
  s.setFocused(true)
  await advance(minute / 2 - 1)
  expect(fetch).toHaveBeenCalledTimes(1)
  await advance(1)
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(fetch).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), false)
  s.terminalClosed('a')
  await advance(20 * minute)
  expect(fetch).toHaveBeenCalledTimes(2)
})

it('kết quả của lượt đọc bắt đầu trước login không làm mất lượt kiểm tra phiên mới', async () => {
  const fetch = vi.fn(async (a: Account) => ok(a))
    .mockResolvedValueOnce({ ...ok(account()), status: 'not_signed_in' })
  const s = start({ fetch })
  expect(s.isLoading('a')).toBe(true)
  s.afterLogin('a')
  await advance()
  expect(s.get('a')?.status).toBe('ok')
  expect(fetch).toHaveBeenCalledTimes(2)
})

it('lỗi liên tiếp không rút ngắn backoff khi login kết thúc', async () => {
  const fetch = vi.fn(async (a: Account) => ({ ...ok(a), status: 'error' as const }))
  const s = start({ fetch })
  await advance()
  for (const n of [1, 2]) {
    s.afterLogin('a')
    await advance(n * minute - 1)
    expect(fetch).toHaveBeenCalledTimes(n)
    await advance(1)
    expect(fetch).toHaveBeenCalledTimes(n + 1)
    expect(fetch).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), false)
  }
})

it('gộp theo tài khoản, polling và làm mới tay thay lịch sau lượt, không dùng quyền refresh tay', async () => {
  const accounts = [account(), account('b', 'codex'), account('c', 'antigravity')]
  const calls: [string, boolean][] = []
  let enabled = true
  const s = start({ accounts: () => accounts, enabled: () => enabled,
    fetch: async (a, _, manual) => { calls.push([a.id, manual]); return ok(a) } })
  await advance()
  calls.length = 0
  for (const a of accounts) s.turnEnded(a.id)
  await advance(15000)
  s.turnEnded('a')
  await s.refresh('c')
  await advance(14999)
  expect(calls).toEqual([['c', true]])
  await advance(1)
  expect(calls).toEqual([['c', true], ['b', false]])
  s.setFocused(false)
  await advance(16000)
  expect(calls).toHaveLength(2)
  s.setFocused(true)
  await advance()
  expect(calls).toEqual([['c', true], ['b', false], ['a', false]])
  s.turnEnded('b')
  enabled = false
  s.schedule()
  s.turnEnded('a')
  enabled = true
  s.schedule()
  await advance(30000)
  expect(calls).toHaveLength(3)
  await advance(9 * minute)
  s.turnEnded('b')
  await advance(30000)
  expect(calls.filter(([id]) => id === 'b')).toHaveLength(2)
})

it('lượt kết thúc khi poll đã bắt đầu vẫn được đọc lại sau 30 giây', async () => {
  const fetch = vi.fn(async (a: Account) => ok(a))
  const s = start({ fetch })
  s.turnEnded('a')
  await advance(29999)
  expect(fetch).toHaveBeenCalledOnce()
  await advance(1)
  expect(fetch).toHaveBeenCalledTimes(2)
})

it('keeps a measurement from a chat across restarts, and checks again only while the sign-in is unknown', async () => {
  const state = new Memory()
  const fetch = vi.fn(async (a: Account) => ok(a)).mockResolvedValueOnce({ ...ok(account()), status: 'not_signed_in' })
  const options = { state, fetch, enabled: (_: Account, last?: UsageSnapshot) => last?.status !== 'ok' }
  const s = start(options)
  await advance()
  expect(fetch).toHaveBeenCalledTimes(1)
  await advance(10 * minute)
  expect(s.get('a')?.status).toBe('ok')
  await advance(60 * minute)
  expect(fetch).toHaveBeenCalledTimes(2)
  const measured = { ...ok(account()), windows: [{ key: 'five_hour', label: '', usedPercent: 40 }] }
  s.record('a', measured)
  s.record('removed', { ...measured, accountId: 'removed' })
  s.dispose()
  await advance()
  const next = start(options)
  expect(next.get('a')).toMatchObject(measured)
  expect(next.get('removed')).toBeUndefined()
  await advance(60 * minute)
  expect(fetch).toHaveBeenCalledTimes(2)
  next.forget('a')
  expect(next.get('a')).toBeUndefined()
})
