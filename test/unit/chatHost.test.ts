import { mkdir, readFile, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { ChatHost } from '../../src/chat/host'
import { home } from './helpers'

const sessionId = 'test'
const signal = new AbortController().signal
const io = () => ({ read: async (file: string) => readFile(file, 'utf8'),
  write: vi.fn(async (path: string, text: string) => writeFile(path, text)),
  confirm: vi.fn(async () => true) })

it('fs áp dụng line/limit, từ chối traversal và symlink thoát root kể cả khi tạo mới', async () => {
  const cwd = join(home, 'work'), outside = join(home, 'work2')
  await mkdir(cwd)
  await mkdir(outside)
  await symlink(outside, join(cwd, 'link'), 'junction')
  await writeFile(join(outside, 'existing'), 'outside')
  const files = io()
  const host = new ChatHost(cwd, [], files)
  const path = join(cwd, 'sample')
  await host.write({ sessionId, path, content: 'one\ntwo\nthree' }, signal)
  expect(await host.read({ sessionId, path, line: 2, limit: 1 })).toEqual({ content: 'two' })
  for (const path of ['link/absent', 'link/existing', '../work2/existing', join(outside, 'existing')]) {
    await expect(host.read({ sessionId, path })).rejects.toThrow()
    await expect(host.write({ sessionId, path, content: 'no' }, signal)).rejects.toThrow()
  }
  expect(files.confirm).toHaveBeenCalledTimes(1)
  files.confirm.mockResolvedValueOnce(false)
  await expect(host.write({ sessionId, path, content: 'no' }, signal)).rejects.toThrow()
  expect(files.write).toHaveBeenCalledTimes(1)
  await host.dispose()
})

it('terminal giới hạn cwd, argv, output UTF-8, wait, kill và release khi đóng', async () => {
  const cwd = join(home, 'jobs')
  await mkdir(cwd)
  const files = io()
  const host = new ChatHost(cwd, [], files)
  const base = { sessionId, command: 'node', args: ['-e', "process.stdout.write('abc🌍x')"] }
  try {
    for (const request of [{ cwd: home }, { command: process.execPath }, { args: ['../outside'] }, { env: [{ name: 'PATH', value: cwd }] }]) {
      await expect(host.create({ ...base, ...request }, signal)).rejects.toThrow()
    }
    expect(files.confirm).not.toHaveBeenCalled()
    files.confirm.mockResolvedValueOnce(false)
    await expect(host.create(base, signal)).rejects.toThrow()
    const { terminalId } = await host.create({ ...base, outputByteLimit: 4 }, signal)
    const job = host.job(terminalId)
    expect(await job.done).toMatchObject({ exitCode: 0 })
    expect(job.read()).toMatchObject({ truncated: true, output: 'x' })
    await host.stop(terminalId, true)
    expect(() => host.job(terminalId)).toThrow()
    const long = await host.create({ ...base, args: ['-e', 'setInterval(()=>{},1000)'] }, signal)
    const running = host.job(long.terminalId)
    await host.dispose()
    expect((await running.done).exitCode).not.toBe(0)
    expect(() => host.job(long.terminalId)).toThrow()
  } finally { await host.dispose() }
})

it.skipIf(process.platform !== 'linux')('đóng cả job tách nhóm sau khi tiến trình cha thoát', async () => {
  const host = new ChatHost(home, [], io())
  const script = "const p=require('child_process').spawn('sleep',['40'],{detached:true,stdio:'ignore'});p.unref();console.log(p.pid)"
  const { terminalId } = await host.create({ sessionId, command: 'node', args: ['-e', script] }, signal)
  const job = host.job(terminalId)
  await job.done
  const pid = Number(job.read().output.trim())
  expect(pid).toBeGreaterThan(1)
  const running = async () => {
    const status = await readFile('/proc/' + pid + '/status', 'utf8').catch(() => '')
    return !!status && !/State:\s+Z/.test(status)
  }
  try {
    expect(await running()).toBe(true)
    await host.dispose()
    await vi.waitFor(async () => expect(await running()).toBe(false))
  } finally {
    if (await running()) process.kill(pid, 'SIGKILL')
  }
})
