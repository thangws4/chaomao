import { randomUUID } from 'node:crypto'
import { chmod, lstat, mkdir, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import type { ProviderId } from './types'

export function homeRoot(setting = '~/.agent-accounts', userHome = homedir()) {
  const path = setting.startsWith('~/') ? join(userHome, setting.slice(2)) : setting
  if (!isAbsolute(path) || resolve(path) === resolve(userHome) || dirname(resolve(path)) === resolve(path)) {
    throw new Error('Cần đường dẫn tuyệt đối đến thư mục riêng')
  }
  return resolve(path)
}

export function accountPath(root: string, provider: ProviderId, id: string) {
  if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id) ||
      !['claude', 'codex', 'antigravity'].includes(provider)) throw new Error('Home không hợp lệ')
  return join(root, provider, id)
}

async function directory(path: string) {
  await mkdir(path, { recursive: true, mode: 0o700 })
  if (!(await lstat(path)).isDirectory()) throw new Error('Home phải là thư mục thật')
}

export async function prepareDirectory(root: string, provider: ProviderId, id: string) {
  const path = accountPath(root, provider, id)
  for (const dir of [root, dirname(path), path]) await directory(dir)
  if (process.platform !== 'win32') await chmod(path, 0o700)
  return path
}

async function inspect(path: string) {
  try { return await lstat(path) }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
}

// Không ghi xuyên link đích. Chỉ thay bản cũ khi bản tạm đã ghi xong.
async function copyFile(source: string, dest: string, replace: boolean) {
  const data = await readFile(source)
  if (!data.length) throw new Error('Cấu hình nguồn rỗng')
  if (!replace) return writeFile(dest, data, { flag: 'wx', mode: 0o600 })
  const tmp = dest + '.' + randomUUID()
  try {
    await writeFile(tmp, data, { flag: 'wx', mode: 0o600 })
    await rename(tmp, dest)
  } finally {
    await rm(tmp, { force: true })
  }
}

export async function mirrorCodexConfig(sourceHome: string, home: string) {
  const source = join(sourceHome, 'config.toml')
  if (!(await inspect(source))?.isFile()) throw new Error('Không đọc được config.toml')
  await directory(home)
  await copyFile(source, join(home, 'config.toml'), true)
}

const allowed = {
  claude: ['settings.json', 'CLAUDE.md', 'agents', 'commands', 'skills', 'plugins'],
  antigravity: ['.gitconfig', '.config/git', '.ssh']
}

export async function linkConfig(provider: keyof typeof allowed, sourceHome: string, home: string, entry: string) {
  if (!allowed[provider].includes(entry)) throw new Error('Không được chia sẻ mục này')
  const source = join(sourceHome, entry)
  const dest = join(home, entry)
  const stat = await inspect(source)
  if (!stat) return false
  if (!stat.isFile() && !stat.isDirectory()) throw new Error('Nguồn phải là file hoặc thư mục thật')
  await directory(home)
  if (dirname(dest) !== home) {
    if (!(await lstat(dirname(source))).isDirectory()) throw new Error('Thư mục nguồn là liên kết')
    await directory(dirname(dest))
  }
  if (await inspect(dest)) return false
  try {
    await symlink(resolve(source), dest, stat.isDirectory() ? 'dir' : 'file')
  } catch (error) {
    if (process.platform !== 'win32' || !['EPERM', 'EACCES'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error
    if (stat.isDirectory()) await symlink(resolve(source), dest, 'junction')
    else await copyFile(source, dest, false)
  }
  return true
}
