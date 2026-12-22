import { createHash } from 'node:crypto'
import { lstat, readFile } from 'node:fs/promises'
import { homedir, userInfo } from 'node:os'
import { join } from 'node:path'
import { exec } from '../../core/exec'
import { safeName } from '../common'

const hash = (text: string) => createHash('sha256').update(text).digest('hex')

export function keychainService(dir?: string) {
  return 'Claude Code-credentials' + (dir ? '-' + hash(dir.normalize('NFC')).slice(0, 8) : '')
}

export async function readCredentials(dir: string | undefined, signal: AbortSignal, platform = process.platform) {
  signal.throwIfAborted()
  let raw: string
  let version: string
  if (platform === 'darwin') {
    const args = ['find-generic-password', '-s', keychainService(dir), '-a', process.env.USER || userInfo().username, '-w']
    const result = await exec('/usr/bin/security', args, { env: {}, signal, timeoutMs: 5000 })
    if (result.code === 44) return
    if (result.code !== 0) throw new Error('Could not read the Keychain')
    raw = result.stdout
    version = hash(raw)
  } else {
    const file = join(dir || join(homedir(), '.claude'), '.credentials.json')
    try {
      const info = await lstat(file)
      if (!info.isFile()) throw new Error('The credentials file is not a regular file')
      version = String(info.mtimeMs)
      raw = await readFile(file, { encoding: 'utf8', signal })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
      throw new Error('Could not read Claude credentials')
    }
  }
  try {
    const oauth = JSON.parse(raw)?.claudeAiOauth
    if (typeof oauth?.accessToken !== 'string' || !oauth.accessToken) return
    if (!Number.isFinite(oauth.expiresAt)) throw new Error()
    return { accessToken: oauth.accessToken as string, expiresAt: oauth.expiresAt as number,
      plan: safeName(oauth.subscriptionType), version }
  } catch {
    throw new Error('Invalid Claude credentials')
  }
}

// Khôi phục nhãn sau reload mà không gọi auth status (CLI có thể ghi cấu hình).
export async function localEmail(dir = homedir()) {
  try {
    const path = join(dir, '.claude.json')
    if (!(await lstat(dir)).isDirectory() || !(await lstat(path)).isFile()) return
    const email: unknown = JSON.parse(await readFile(path, 'utf8'))?.oauthAccount?.emailAddress
    if (typeof email === 'string' && /^[^@\s/\\]+@[^@\s/\\]+$/.test(email)) return email
  } catch { /* Cấu hình tùy chọn, không ảnh hưởng việc đọc hạn mức. */ }
}
