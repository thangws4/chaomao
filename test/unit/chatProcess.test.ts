import { readFile } from 'node:fs/promises'
import { once } from 'node:events'
import { expect, it, vi } from 'vitest'
import { launch } from '../../src/chat/process'
import { home } from './helpers'

it.skipIf(process.platform !== 'linux')('đóng cả job tách nhóm sau khi tiến trình cha thoát', async () => {
  const script = "const p=require('child_process').spawn('sleep',['40'],{detached:true,stdio:'ignore'});p.unref();console.log(p.pid)"
  const { child, stop } = launch(process.execPath, ['-e', script], {}, home)
  let output = ''
  child.stdout.on('data', data => { output += data })
  await once(child, 'close')
  const pid = Number(output.trim())
  expect(pid).toBeGreaterThan(1)
  const running = async () => {
    const status = await readFile('/proc/' + pid + '/status', 'utf8').catch(() => '')
    return !!status && !/State:\s+Z/.test(status)
  }
  try {
    expect(await running()).toBe(true)
    await stop()
    await vi.waitFor(async () => expect(await running()).toBe(false))
  } finally {
    if (await running()) process.kill(pid, 'SIGKILL')
  }
})
