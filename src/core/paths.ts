import type { Stats } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { chmod, lstat, mkdir, realpath, stat, open, readlink, rename, rm, symlink, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import type { Account, ProviderId } from './types'

export function homeRoot(setting = '~/.agent-accounts', userHome = homedir()) {
  const prefix = /^(?:~|\$HOME|\$\{env:HOME\})(?:[\\/]|$)/
  const path = prefix.test(setting) ? join(userHome, setting.replace(prefix, '').replaceAll('\\', '/')) : setting
  if (resolve(path) === resolve(userHome) && prefix.test(setting)) return join(userHome, '.agent-accounts')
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
async function copyFile(source: { target: string; info: Stats }, dest: string, replace: boolean) {
  const file = await open(source.target, 'r')
  let data: Buffer
  try {
    const info = await file.stat()
    if (info.dev !== source.info.dev || info.ino !== source.info.ino ||
        !info.isFile() || info.nlink !== 1) throw new Error('Nguồn cấu hình không hợp lệ')
    data = await file.readFile()
  } finally { await file.close() }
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

async function configSource(path: string) {
  if (!await inspect(path)) return
  const target = await realpath(path)
  if (/[\\/]credential-user-scope[\\/]|[\\/]\.config[\\/]orca(?:[\\/]|$)/i.test(target) ||
      /^(?:\.credentials\.json|\.claude(?:\.json)?|\.codex|auth\.json|\.gemini|antigravity-cli|credential-user-scope|projects|history.*|antigravity-oauth-token.*)$/i.test(basename(target)) ||
      /[\\/]\.claude[\\/](?:projects|history[^\\/]*)[\\/]/i.test(target)) {
    throw new Error('Nguồn cấu hình trỏ tới dữ liệu riêng')
  }
  const info = await stat(target)
  // realpath cannot reveal a credential hard-linked under an allowed name.
  if (info.isFile() && info.nlink > 1) throw new Error('Cấu hình nguồn có liên kết cứng')
  return { target, info }
}

export async function mirrorCodexConfig(sourceHome: string, home: string) {
  const source = await configSource(join(sourceHome, 'config.toml'))
  if (!source) return 'missing'
  if (!source.info.isFile()) throw new Error('Không đọc được config.toml')
  await directory(home)
  const dest = join(home, 'config.toml')
  if ((await inspect(dest))?.isSymbolicLink()) throw new Error('Đích config.toml là liên kết')
  await copyFile(source, dest, true)
  return 'copied'
}

export const allowed = {
  claude: ['settings.json', 'CLAUDE.md', 'agents', 'commands', 'skills', 'plugins'],
  antigravity: ['.gitconfig', '.config/git', '.ssh']
}

export async function linkConfig(provider: keyof typeof allowed, sourceHome: string, home: string, entry: string) {
  if (!allowed[provider].includes(entry)) throw new Error('Không được chia sẻ mục này')
  const source = join(sourceHome, entry)
  const dest = join(home, entry)
  const resolved = await configSource(source)
  if (!resolved) return false
  const { info: stat, target } = resolved
  if (provider === 'antigravity' && entry !== '.ssh' && /[\\/]\.ssh(?:[\\/]|$)/i.test(target)) {
    throw new Error('Không chia sẻ SSH qua cấu hình Git')
  }
  if (provider === 'antigravity' && (entry === '.gitconfig' ? !stat.isFile() : !stat.isDirectory())) {
    throw new Error('Sai loại mục cấu hình agy')
  }
  if (!stat.isFile() && !stat.isDirectory()) throw new Error('Nguồn phải là file hoặc thư mục thật')
  await directory(home)
  if (dirname(dest) !== home) {
    await directory(dirname(dest))
  }
  if (await inspect(dest)) return false
  try {
    await symlink(target, dest, stat.isDirectory() ? 'dir' : 'file')
  } catch (error) {
    if (process.platform !== 'win32' || !['EPERM', 'EACCES'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error
    if (stat.isDirectory()) await symlink(target, dest, 'junction')
    else await copyFile(resolved, dest, false)
  }
  return true
}

// Khi bỏ chọn một mục, chỉ gỡ đúng symlink mà extension có thể đã tạo.
export async function unlinkSharedEntry(home: string, entry: string) {
  if (!allowed.antigravity.includes(entry)) throw new Error('Mục không hợp lệ')
  const dest = join(home, entry)
  if (!(await inspect(dirname(dest)))?.isDirectory() || !(await inspect(dest))?.isSymbolicLink()) return
  const source = join(homedir(), entry)
  if (await inspect(source) && await readlink(dest) === await realpath(source)) await unlink(dest)
}

// Chỉ cho phép xóa đúng thư mục UUID trong root hiện tại, không đi qua symlink.
export async function removeAccountHome(root: string, account: Account) {
  if (account.isSystemDefault) throw new Error('Không thể xóa home mặc định')
  const path = accountPath(root, account.provider, account.id)
  if (path !== account.homeDir) throw new Error('Home nằm ngoài thư mục quản lý hiện tại')
  for (const dir of [root, dirname(path), path]) {
    const info = await inspect(dir)
    if (!info) return
    if (!info.isDirectory()) throw new Error('Không xóa qua liên kết')
  }
  await rm(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}
