import { randomUUID } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { killTree, spawnCli } from '../core/exec'
import type { Env } from '../core/env'

// Linux tools can start a new group. Match detached jobs by a per-launch
// marker and protect shared Codex daemons (including their worker trees).
async function jobs(marker: string, group?: number) {
  const key = Buffer.from('AGENT_ACCOUNTS_CHAT=' + marker + '\0')
  const pids = (await readdir('/proc')).filter(name => /^\d+$/.test(name))
  const parents = new Map<number, number>()
  const shared = new Set<number>()
  const owned = new Set<number>()
  const inspect = async (pid: number) => {
    try {
      const dir = '/proc/' + pid
      const stat = await readFile(dir + '/stat', 'utf8')
      const [, parent, pgid] = stat.slice(stat.lastIndexOf(')') + 2).split(' ')
      parents.set(pid, Number(parent))
      if (Number(pgid) !== group) {
        const env = await readFile(dir + '/environ')
        const at = env.indexOf(key)
        if (at < 0 || (at && env[at - 1] !== 0)) return
      }
      const argv = (await readFile(dir + '/cmdline', 'utf8')).split('\0')
      if ((argv.includes('app-server') && argv.includes('--managed-daemon')) ||
          (argv.includes('daemon') && argv.includes('pid-update-loop'))) shared.add(pid)
      owned.add(pid)
    } catch { /* exited or inaccessible */ }
  }
  for (let i = 0; i < pids.length; i += 24) await Promise.all(pids.slice(i, i + 24).map(p => inspect(Number(p))))
  let count
  do {
    count = shared.size
    for (const [pid, parent] of parents) if (shared.has(parent)) shared.add(pid)
  } while (shared.size > count)
  for (const pid of shared) owned.delete(pid)
  return { owned, shared }
}

function killJobs(pids: Set<number>) {
  for (const pid of pids) {
    try { process.kill(pid, 'SIGKILL') } catch { /* exited */ }
  }
}

export function launch(file: string, args: string[], env: Env, cwd: string) {
  const marker = randomUUID()
  const child = spawnCli(file, args, { ...env, AGENT_ACCOUNTS_CHAT: marker }, cwd)
  let stopped: Promise<void> | undefined
  async function stop() {
    const linux = process.platform === 'linux'
    const tree = linux && child.pid ? await jobs(marker, child.pid).catch(() => undefined) : undefined
    // A group signal cannot exclude a shared server in that same group.
    const killed = tree?.shared.size ? undefined : killTree(child)
    if (tree?.shared.size) {
      child.kill('SIGKILL')
      killJobs(tree.owned)
    }
    // Detached jobs may have inherited the pipes, delaying the 'close' event.
    child.stdin.destroy()
    child.stdout.destroy()
    child.stderr.destroy()
    await killed
    if (linux) await jobs(marker).then(tree => killJobs(tree.owned)).catch(() => {})
  }
  return { child, stop: () => stopped ??= stop() }
}
