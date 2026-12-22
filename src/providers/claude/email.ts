import { lstat, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

// Khôi phục nhãn sau reload mà không gọi auth status (CLI có thể ghi cấu hình).
export async function localEmail(dir = homedir()) {
  try {
    const path = join(dir, '.claude.json')
    if (!(await lstat(dir)).isDirectory() || !(await lstat(path)).isFile()) return
    const email: unknown = JSON.parse(await readFile(path, 'utf8'))?.oauthAccount?.emailAddress
    if (typeof email === 'string' && /^[^@\s/\\]+@[^@\s/\\]+$/.test(email)) return email
  } catch { /* Cấu hình tùy chọn, không ảnh hưởng việc đọc hạn mức. */ }
}
