import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstat, readFile, writeFile } from 'node:fs/promises'
import { homedir, userInfo } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

async function credentials(dir) {
  if (process.platform === 'darwin') {
    const suffix = dir ? '-' + createHash('sha256').update(dir.normalize('NFC')).digest('hex').slice(0, 8) : ''
    const { stdout } = await promisify(execFile)('/usr/bin/security', [
      'find-generic-password', '-s', 'Claude Code-credentials' + suffix,
      '-a', process.env.USER || userInfo().username, '-w'
    ], { timeout: 5000 })
    return stdout
  }
  const file = join(dir || join(homedir(), '.claude'), '.credentials.json')
  if (!(await lstat(file)).isFile()) throw new Error()
  return readFile(file, 'utf8')
}

// Chỉ giữ chuỗi thời gian ISO. Che cả các định danh nằm trong tên khóa động.
function sanitize(value, sensitive = false, field) {
  const hidden = '<redacted>'
  if (value === null) return null
  if (Array.isArray(value)) return value.map(item => sanitize(item, sensitive))
  if (typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item], i) => {
      const safe = /^[a-zA-Z_][a-zA-Z_0-9]{0,63}$/.test(key) && !/^(?:sk_|eyJ|ghp_)|[a-f\d]{16}/i.test(key)
      const privateField = /email|uuid|id$|^id_|_id_|org|account|user|token|secret|key|password|auth(?!_apps)/i.test(key)
      return [safe ? key : hidden + i, sanitize(item, sensitive || privateField, key)]
    }))
  }
  if (sensitive) return hidden
  if (typeof value === 'number' && !['utilization', 'monthly_limit', 'used_credits'].includes(field)) return hidden
  if (typeof value !== 'string') return value
  return /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value) ? value : hidden
}

async function capture() {
  const oauth = JSON.parse(await credentials(process.env.CLAUDE_CONFIG_DIR))?.claudeAiOauth
  if (!Number.isFinite(oauth?.expiresAt) || oauth.expiresAt <= Date.now() ||
      typeof oauth.accessToken !== 'string' || !oauth.accessToken) {
    console.error('Thiếu credential Claude còn hạn. Chưa gửi yêu cầu.')
    return false
  }
  const response = await fetch('https://api.anthropic.com/api/oauth/usage', {
    method: 'GET', signal: AbortSignal.timeout(15000), redirect: 'error',
    headers: { Authorization: 'Bearer ' + oauth.accessToken, 'anthropic-beta': 'oauth-2025-04-20',
      'User-Agent': 'claude-code/2.1.337 (Agent Accounts)' }
  })
  if (response.status !== 200) {
    console.error('HTTP ' + response.status + '. Không ghi fixture.')
    return false
  }
  const data = await response.json()
  if (!data || typeof data !== 'object') throw new Error()
  const output = new URL('../test/fixtures/claude-usage-200.json', import.meta.url)
  await writeFile(output, JSON.stringify(sanitize(data), null, 2) + '\n', { mode: 0o600, flag: 'wx' })
  console.log('HTTP 200. Đã ghi fixture đã lọc. Kiểm tra lại trước khi chia sẻ.')
  return true
}

try {
  if (!await capture()) process.exitCode = 1
} catch {
  console.error('Không thể chụp mẫu. Kiểm tra credential, kết nối và tệp đích. Script không ghi đè tệp đã có.')
  process.exitCode = 1
}
