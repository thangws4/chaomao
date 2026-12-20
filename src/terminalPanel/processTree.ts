import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { promisify } from 'node:util'
import type { Pty } from './ptyHost'

const run = promisify(execFile)

// A managed server launched by a default account or explicit opt-in may
// already be serving other terminals. Detached test jobs still belong to us.
export function sharedServer(argv: string[]) {
  return argv.includes('app-server') && (argv.includes('--managed-daemon') ||
    (argv.includes('daemon') && argv.includes('pid-update-loop')))
}

// Raw-mode TUIs can disable ISIG. Signal the foreground job directly on
// POSIX, leaving the interactive shell alive to print the exit status.
export async function interruptPty(pty: Pty, running: () => boolean) {
  if (process.platform !== 'win32') {
    try {
      const { stdout } = await run('/bin/ps', ['-p', String(pty.pid), '-o', 'tpgid='], { timeout: 500 })
      const group = Number(stdout.trim())
      if (!running()) return
      if (Number.isSafeInteger(group) && group > 1 && group !== pty.pid) {
        process.kill(-group, 'SIGINT')
        return
      }
    } catch { /* No job control. Try the terminal interrupt character. */ }
  }
  if (running()) pty.write('\x03')
}

// Interactive shells put jobs in separate process groups. Also find reparented
// Linux jobs (including double forks) by a random marker unique to this PTY, never by CLI name.
async function descendants(pid: number, marker: string) {
  const linux = process.platform === 'linux'
  const { stdout } = await run('/bin/ps', ['-A', '-o', linux ? 'pid=,ppid=,sid=,uid=' : 'pid=,ppid=,pgid=,uid='],
    { timeout: 2000, maxBuffer: 4 << 20 })
  const rows = stdout.trim().split('\n').map(line => line.trim().split(/\s+/).map(Number))
    .filter(([id,,, uid]) => id > 1 && uid === process.getuid?.())
  const found = new Set([pid])
  const shared = new Set<number>()
  if (linux) {
    const key = Buffer.from('AGENT_ACCOUNTS_PTY=' + marker + '\0')
    const inspect = async ([id, , sid]: number[]) => {
      try {
        if (sid !== pid) {
          const env = await readFile('/proc/' + id + '/environ')
          const at = env.indexOf(key)
          if (at < 0 || (at > 0 && env[at - 1] !== 0)) return
        }
        const args = await readFile('/proc/' + id + '/cmdline', 'utf8')
        if (sharedServer(args.split('\0'))) shared.add(id)
        else found.add(id)
      } catch { /* already gone or inaccessible */ }
    }
    // Several PTYs may close together. Bound open procfs descriptors.
    for (let i = 0; i < rows.length; i += 32) await Promise.all(rows.slice(i, i + 32).map(inspect))
  }
  let count
  do {
    count = found.size
    for (const [id, parent] of rows) if (found.has(parent) && !shared.has(id)) found.add(id)
  } while (found.size !== count)
  // A managed server can itself fork workers carrying the same marker.
  do {
    count = shared.size
    for (const [id, parent] of rows) if (shared.has(parent)) shared.add(id)
  } while (shared.size !== count)
  for (const id of shared) found.delete(id)
  found.delete(pid)
  return [...found].reverse()
}

export async function killPty(pty: Pty, marker: string, exited: () => boolean) {
  try {
    if (process.platform === 'win32') {
      if (!exited()) await run(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe'),
        ['/T', '/F', '/PID', String(pty.pid)], { windowsHide: true, timeout: 2000 })
    } else {
      const jobs = await descendants(pty.pid, marker)
      for (const pid of jobs) {
        try { process.kill(pid, 'SIGTERM') } catch { /* exited */ }
      }
      if (!exited()) pty.kill('SIGHUP')
      const deadline = Date.now() + 1000
      while (Date.now() < deadline && (!exited() || jobs.some(alive))) await wait(50)
      for (const pid of await descendants(pty.pid, marker)) {
        try { process.kill(pid, 'SIGKILL') } catch { /* exited */ }
      }
    }
  } finally {
    if (!exited()) pty.kill(process.platform === 'win32' ? undefined : 'SIGKILL')
  }
}

function alive(pid: number) {
  try { process.kill(pid, 0); return true } catch { return false }
}
