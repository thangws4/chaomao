import { execFileSync } from 'node:child_process'
import { readFileSync, readlinkSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'

// Only examine the disposable test HOME and never print argv or environment.
function remaining(home) {
  const pids = execFileSync('/bin/ps', ['-u', String(process.getuid()), '-o', 'pid='], { encoding: 'utf8' })
  const inside = path => path === home || path.startsWith(home + '/')
  return pids.trim().split(/\s+/).map(Number).filter(pid => {
    if (pid === process.pid) return false
    try {
      const cwd = readlinkSync('/proc/' + pid + '/cwd').replace(/ \(deleted\)$/, '')
      if (inside(cwd)) return true
      const env = readFileSync('/proc/' + pid + '/environ', 'utf8')
      return env.split('\0').some(pair => /^(HOME|CODEX_HOME|CLAUDE_CONFIG_DIR)=/.test(pair) &&
        inside(pair.slice(pair.indexOf('=') + 1)))
    } catch { return false }
  })
}

export async function checkProcesses(home) {
  if (process.platform !== 'linux') return
  for (let i = 0; i < 15; i++) {
    if (!remaining(home).length) return
    await wait(200)
  }
  const live = remaining(home)
  if (live.length) {
    for (const pid of live) {
      try { process.kill(pid, 'SIGKILL') } catch { /* already stopped */ }
    }
    throw new Error('Tiến trình còn sót trong HOME tạm: ' + live.length)
  }
}
