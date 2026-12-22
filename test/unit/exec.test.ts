import { spawn, type ChildProcess } from 'node:child_process'
import type * as childProcess from 'node:child_process'
import { EventEmitter } from 'node:events'
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { expect, it, vi } from 'vitest'
import { exec, windowsCommand, resolveCli } from '../../src/core/exec'
import { Log, redact } from '../../src/core/log'
import { home } from './helpers'

vi.mock('node:child_process', async original => {
  const real = await original<typeof childProcess>()
  return { ...real, spawn: vi.fn(real.spawn) }
})

const options = { cwd: home, env: { HOME: home, USERPROFILE: home, NODE_OPTIONS: null } }
const sleep = ['-e', 'setInterval(()=>{},1000)']

it('spawn giữ nguyên argv, mã thoát và stderr', async () => {
  const arg = '$(exit 8) "test" & | *'
  const result = await exec(process.execPath, ['-e',
    'process.stdout.write(process.argv[1]);process.stderr.write("warning");process.exitCode=7', arg], options)
  expect(result).toEqual({ code: 7, stdout: arg, stderr: 'warning' })
})

it('reports a process that Node could not give pipes, without an uncaught error', async () => {
  const child = new EventEmitter()
  vi.mocked(spawn).mockReturnValueOnce(child as ChildProcess)
  await expect(exec(process.execPath, [], options)).rejects.toThrow('Could not start the process')
  // Node emits this on the next tick. Without a listener it would stop the extension host.
  expect(() => child.emit('error', Object.assign(new Error('spawn EMFILE'), { code: 'EMFILE' }))).not.toThrow()
})

it('timeout và abort cả trước và sau spawn', async () => {
  await expect(exec(process.execPath, sleep, { ...options, timeoutMs: 40 })).rejects.toThrow('Timeout')
  const ctrl = new AbortController()
  const run = () => exec(process.execPath, sleep, { ...options, signal: ctrl.signal })
  const running = run()
  ctrl.abort()
  await expect(running).rejects.toThrow('Aborted')
  await expect(run()).rejects.toThrow('Aborted')
})

it('abort dừng cả tiến trình cháu đã khởi động', async () => {
  const ctrl = new AbortController()
  const script = 'require("node:fs").writeFileSync("ready","");setTimeout(()=>require("node:fs").writeFileSync("late",""),400)'
  const child = exec(process.execPath, ['-e', 'require("node:child_process").spawn(process.execPath,["-e",process.argv[1]])', script],
    { ...options, signal: ctrl.signal })
  try {
    await expect.poll(() => existsSync(join(home, 'ready')), { interval: 10, timeout: 2000 }).toBe(true)
  } finally {
    ctrl.abort()
    await expect(child).rejects.toThrow('Aborted')
  }
  await wait(500)
  expect(existsSync(join(home, 'late'))).toBe(false)
})

it('lọc header, JSON, biến môi trường, URL và chuỗi bí mật độc lập', () => {
  const lines: string[] = []
  const log = new Log({ appendLine: s => lines.push(s), dispose() {} })
  log.write('401 Authorization: Bearer hidden.value')
  log.write('{"accessToken":"hidden", "refresh_token": "hidden value"} OPENAI_API_KEY=hidden')
  log.write('https://invalid.test/?q=hidden sk-' + 'hidden ya29.hidden eyJhidden.payload.sig')
  expect(lines.join(' ')).not.toContain('hidden')
  expect(lines[0]).toContain('401')
  expect(redact('token_expired')).toBe('token_expired')
})

it('thiếu executable trả ENOENT và không đưa argv vào lỗi', async () => {
  const missing = join(home, 'missing-cli')
  await expect(exec(missing, ['hidden'], options)).rejects.toThrow(/^ENOENT$/)
})

it('lọc chuỗi 64 KB nhiều dấu gạch trong thời gian hữu hạn', () => {
  const input = 'a-'.repeat(32_000)
  const started = performance.now()
  expect(redact(input).length).toBeLessThanOrEqual(4096)
  expect(performance.now() - started).toBeLessThan(250)
})

it('exec không truyền tiếp override nếu adapter quên đặt null', async () => {
  vi.stubEnv('CODEX_HOME', home)
  vi.stubEnv('CLAUDE_CONFIG_DIR', home)
  const script = "if (process.env.CLAUDE_CONFIG_DIR || process.env.CODEX_HOME) process.exitCode = 42"
  expect((await exec(process.execPath, ['-e', script], options)).code).toBe(0)
})

it('phân giải shim theo PATHEXT và bảo vệ đường dẫn có khoảng trắng', async () => {
  const path = join(home, 'test cli.cmd')
  writeFileSync(path, '@echo off\r\necho %~1\r\n')
  const env = { PATH: home, PATHEXT: '.exe;.cmd' }
  expect(resolveCli('test cli', env, true)).toBe(path)
  expect(windowsCommand(path, ['app-server']).args).toEqual(['/d', '/s', '/c', '""' + path + '" "app-server""'])
  expect(() => windowsCommand(path, ['%PATH%'])).toThrow()
  if (process.platform === 'win32') {
    const result = await exec('test cli', ['hello'], { env })
    expect(result.stdout.trim()).toBe('hello')
  }
})
