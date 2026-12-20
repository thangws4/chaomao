import { EventEmitter } from 'node:events'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { afterEach, expect, it, vi } from 'vitest'
import { killTree, spawnCli } from '../../src/core/exec'
import { readCodex } from '../../src/providers/codex/appServerClient'
import { home } from './helpers'

vi.mock('../../src/core/exec', async importOriginal => ({
  ...await importOriginal<typeof import('../../src/core/exec')>(), spawnCli: vi.fn(), killTree: vi.fn()
}))

const fixture = (name: string) => readFileSync(join('test/fixtures', 'codex-' + name + '.json'), 'utf8')
const frame = (name: string) => JSON.stringify(JSON.parse(fixture(name))) + '\n'
const hello = '{"id":1,"result":{}}\n'
const signedIn = frame('account-chatgpt-synthetic')
afterEach(() => { vi.useRealTimers(); vi.clearAllMocks() })

async function start(mode: 'usage' | 'identity' = 'usage') {
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough()
  })
  const messages: unknown[] = []
  let ready!: () => void
  const initialized = new Promise<void>(resolve => { ready = resolve })
  child.stdin.on('data', chunk => {
    messages.push(JSON.parse(chunk.toString()))
    ready()
  })
  const env = { CODEX_HOME: join(home, 'new') }
  vi.mocked(spawnCli).mockImplementation(() => {
    expect(existsSync(env.CODEX_HOME)).toBe(true)
    return child as unknown as ReturnType<typeof spawnCli>
  })
  const controller = new AbortController()
  const result = readCodex(env, controller.signal, mode)
  await Promise.race([initialized, result])
  expect(spawnCli).toHaveBeenCalledWith('codex', ['app-server'], env)
  return { child, messages, result, controller }
}

it('NDJSON chia chunk, nhiều dòng và notification xen kẽ, kill cả cây khi thành công', async () => {
  const { child, result, messages } = await start()
  child.stdout.write(hello.slice(0, 7))
  expect(messages).toHaveLength(1)
  child.stdout.write(hello.slice(7) + '{"method":"configWarning"}\n' + signedIn + '{"method":"account/updated"}\n')
  const limits = frame('ratelimits')
  child.stdout.write(limits.slice(0, 50))
  child.stdout.write(limits.slice(50))
  expect((await result).limits?.rateLimits.primary?.usedPercent).toBe(16)
  expect(messages).toEqual([
    { id: 1, method: 'initialize', params: { clientInfo: { name: 'agent_accounts', title: null, version: '0.1.0' }, capabilities: null } },
    { method: 'initialized' },
    { id: 2, method: 'account/read', params: { refreshToken: false } },
    { id: 3, method: 'account/rateLimits/read', params: { excludeResetCreditDetails: true } }
  ])
  expect(killTree).toHaveBeenCalledExactlyOnceWith(child)
})

it.each(['account-null', 'account-apikey-synthetic', 'account-chatgpt-synthetic'])('dừng sau account/read với %s', async name => {
  const { child, result, messages } = await start(name.includes('chatgpt') ? 'identity' : 'usage')
  child.stdout.write(hello + frame(name))
  expect((await result).account).toEqual(JSON.parse(fixture(name)).result.account)
  expect(messages).toHaveLength(3)
  expect(killTree).toHaveBeenCalledExactlyOnceWith(child)
})

it('timeout 15 giây cho toàn phiên, không gia hạn khi có phản hồi', async () => {
  vi.useFakeTimers()
  const { child, result } = await start()
  await vi.advanceTimersByTimeAsync(14999)
  child.stdout.write(hello)
  expect(killTree).not.toHaveBeenCalled()
  const rejected = expect(result).rejects.toThrow('Timeout')
  await vi.advanceTimersByTimeAsync(1)
  await rejected
  expect(killTree).toHaveBeenCalledExactlyOnceWith(child)
  expect(vi.getTimerCount()).toBe(0)
})

it.each(['exit', 'abort', 'error', 'invalid', 'rpc'])('dọn ngay khi %s', async reason => {
  const { child, result, controller } = await start()
  switch (reason) {
    case 'exit': child.emit('exit', 1); break
    case 'abort': controller.abort(); break
    case 'error': child.emit('error', new Error('private')); break
    case 'invalid': child.stdout.write('{private\n'); break
    case 'rpc': child.stdout.write(hello + signedIn + frame('ratelimits-not-signed-in')); break
  }
  if (reason === 'rpc') await expect(result).rejects.toMatchObject({ status: 'not_signed_in' })
  else await expect(result).rejects.toThrow(/^(?!.*private).+/)
  expect(killTree).toHaveBeenCalledExactlyOnceWith(child)
})

it('abort chờ killTree hoàn tất trước khi giải phóng home', async () => {
  let release!: () => void
  const stopped = new Promise<void>(resolve => { release = resolve })
  vi.mocked(killTree).mockReturnValueOnce(stopped)
  const { result, controller } = await start()
  const ended = vi.fn()
  const done = result.catch(ended)
  controller.abort()
  await new Promise(resolve => setImmediate(resolve))
  expect(ended).not.toHaveBeenCalled()
  release()
  await done
  expect(ended).toHaveBeenCalledOnce()
})
