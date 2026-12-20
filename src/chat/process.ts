import { randomUUID } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { killTree, spawnCli } from '../core/exec'
import type { Env } from '../core/env'

// A tool can start a new process group and outlive its parent. On Linux also
// reap detached children carrying this launch's marker, never by name or cwd.
async function reapDetached(marker: string) {
  if (process.platform !== 'linux') return
  const key = Buffer.from('AGENT_ACCOUNTS_CHAT=' + marker + '\0')
  const pids = (await readdir('/proc')).filter(name => /^\d+$/.test(name))
  const check = async (pid: string) => {
    try {
      const env = await readFile('/proc/' + pid + '/environ')
      const at = env.indexOf(key)
      if (at >= 0 && (at === 0 || env[at - 1] === 0)) process.kill(Number(pid), 'SIGKILL')
    } catch { /* exited or inaccessible */ }
  }
  for (let i = 0; i < pids.length; i += 24) await Promise.all(pids.slice(i, i + 24).map(check))
}

export function launch(file: string, args: string[], env: Env, cwd: string) {
  const marker = randomUUID()
  const child = spawnCli(file, args, { ...env, AGENT_ACCOUNTS_CHAT: marker }, cwd)
  let stopped: Promise<void> | undefined
  async function stop() {
    const killed = killTree(child)
    // Detached jobs may have inherited the pipes, delaying the 'close' event.
    child.stdin.destroy()
    child.stdout.destroy()
    child.stderr.destroy()
    await killed
    await reapDetached(marker).catch(() => {})
  }
  return { child, stop: () => stopped ??= stop() }
}
