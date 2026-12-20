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

it.skipIf(process.platform !== 'linux').each([
  ['app-server', '--managed-daemon'], ['daemon', 'pid-update-loop']
])('giữ server chung %s %s và worker khi đóng phiên', async (command, flag) => {
  const worker = "const p=require('child_process').spawn('sleep',['30']);console.log(process.pid,p.pid)"
  const script = "require('child_process').spawn(process.execPath,['-e',process.argv[1],'--',...process.argv.slice(2)]," +
    "{stdio:'inherit',detached:process.argv[2]==='app-server'})"
  const { child, stop } = launch(process.execPath, ['-e', script, worker, command, flag], {}, home)
  const [line] = await once(child.stdout, 'data')
  const pids = String(line).trim().split(' ').map(Number)
  try {
    await stop()
    expect(pids).toHaveLength(2)
    for (const pid of pids) expect(await readFile('/proc/' + pid + '/status', 'utf8')).not.toMatch(/State:\s+Z/)
  } finally {
    await stop()
    for (const pid of pids.reverse()) if (pid > 1) {
      try { process.kill(pid, 'SIGKILL') } catch { /* already gone */ }
    }
  }
})
