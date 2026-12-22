import type { Stats } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { chmod, lstat, mkdir, readFile, realpath, stat, open, readlink, rename, rm, symlink, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import type { Account, ProviderId } from './types'

export function homeRoot(setting = '~/.agent-accounts', userHome = homedir()) {
  const prefix = /^(?:~|\$HOME|\$\{env:HOME\})(?:[\\/]|$)/
  const path = prefix.test(setting) ? join(userHome, setting.replace(prefix, '').replaceAll('\\', '/')) : setting
  if (resolve(path) === resolve(userHome) && prefix.test(setting)) return join(userHome, '.agent-accounts')
  if (!isAbsolute(path) || resolve(path) === resolve(userHome) || dirname(resolve(path)) === resolve(path)) {
    throw new Error('An absolute path to a dedicated folder is required')
  }
  return resolve(path)
}

export function accountPath(root: string, provider: ProviderId, id: string) {
  if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id) ||
      !['claude', 'codex', 'antigravity'].includes(provider)) throw new Error('Invalid account home folder')
  return join(root, provider, id)
}

async function directory(path: string) {
  await mkdir(path, { recursive: true, mode: 0o700 })
  if (!(await lstat(path)).isDirectory()) throw new Error('The home folder must be a directory, not a link')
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

type Table = { key?: string[]; text: string }
const part = /"(?:[^"\\]|\\.)*"|'[^']*'|[\w-]+/.source
// Each part of the key can match in one way only, so a broken header fails at once.
const tableHeader = new RegExp(`^\\s*\\[\\[?\\s*((?:${part})(?:\\s*\\.\\s*(?:${part}))*)\\s*\\]\\]?\\s*(?:#.*)?$`)

/** Splits TOML at its table headers. Undefined if a header cannot be read. */
function tables(toml: string) {
  const result: Table[] = [{ text: '' }]
  let string = '', depth = 0
  for (const line of toml.split(/(?<=\n)/)) {
    if (!string && !depth && /^\s*\[/.test(line)) {
      const header = tableHeader.exec(line.trimEnd())
      if (!header) return
      const key = [...header[1].matchAll(/"((?:[^"\\]|\\.)*)"|'([^']*)'|([\w-]+)/g)].map(part => {
        try { return part[1] === undefined ? part[2] ?? part[3] : JSON.parse('"' + part[1] + '"') as string } catch { return part[1] }
      })
      result.push({ key, text: line })
      continue
    }
    result.at(-1)!.text += line
    // Multi-line strings and arrays can hold lines that look like a header.
    for (let i = 0; i < line.length; i++) {
      const next = line[i], long = line.slice(i, i + 3)
      if (string) {
        if (next === '\\' && string[0] === '"') i++
        else if (line.startsWith(string, i)) { i += string.length - 1; string = '' }
      } else if (long === '"""' || long === "'''") { string = long; i += 2 }
      else if (next === '"' || next === "'") string = next
      else if (next === '#') break
      else if (next === '[' || next === '{') depth++
      else if (next === ']' || next === '}') depth--
    }
    // A plain string ends on its line.
    if (string.length === 1) string = ''
  }
  return result
}

const shareable = new Set(['plugins', 'marketplaces'])
function groups(parts: Table[]) {
  const found = new Map<string, string>()
  for (const { key, text } of parts) {
    if (!key || !shareable.has(key[0])) continue
    // `[plugins]` holds inline tables, which these rules cannot compare.
    if (key.length < 2) return
    const id = JSON.stringify(key.slice(0, 2))
    found.set(id, (found.get(id) ?? '') + text.trimEnd() + '\n')
  }
  return found
}

/** The new shared configuration with the plugins that this account added, changed or removed since the last copy. */
export function mergePlugins(shared: string, own: string, last: string) {
  if (own === last) return shared
  const parts = tables(shared)
  const [next, mine, before] = [parts, tables(own), tables(last)].map(list => list && groups(list))
  if (!parts || !next || !mine || !before || /^\s*(?:plugins|marketplaces)\s*[.=]/m.test(parts[0].text)) {
    // Keep the configuration of the account instead of losing its plugins.
    throw new Error('The plugins in config.toml cannot be combined')
  }
  const changed = new Set([...mine.keys(), ...before.keys()].filter(id => mine.get(id) !== before.get(id)))
  const kept = parts.filter(({ key }) => !key || key.length < 2 || !changed.has(JSON.stringify(key.slice(0, 2)))).map(part => part.text).join('')
  const added = [...changed].flatMap(id => mine.get(id) ?? [])
  return added.length ? kept.trimEnd() + '\n\n' + added.join('\n') : kept
}

// Không ghi xuyên link đích. Chỉ thay bản cũ khi bản tạm đã ghi xong.
async function copyFile(source: { target: string; info: Stats }, dest: string, replace: boolean, merge = (data: Buffer) => data) {
  const file = await open(source.target, 'r')
  let data: Buffer
  try {
    const info = await file.stat()
    if (info.dev !== source.info.dev || info.ino !== source.info.ino ||
        !info.isFile() || info.nlink !== 1) throw new Error('Invalid configuration source')
    data = await file.readFile()
  } finally { await file.close() }
  if (!data.length) throw new Error('The source configuration is empty')
  data = merge(data)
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
    throw new Error('The configuration source points to private data')
  }
  const info = await stat(target)
  // realpath cannot reveal a credential hard-linked under an allowed name.
  if (info.isFile() && info.nlink > 1) throw new Error('The source configuration has a hard link')
  return { target, info }
}

export async function mirrorCodexConfig(sourceHome: string, home: string) {
  const source = await configSource(join(sourceHome, 'config.toml'))
  if (!source) return 'missing'
  if (!source.info.isFile()) throw new Error('Could not read config.toml')
  await directory(home)
  const dest = join(home, 'config.toml')
  const old = await inspect(dest)
  if (old?.isSymbolicLink()) throw new Error('The destination config.toml is a link')
  // The last shared version tells the changes of this account from those of the shared file.
  const copy = join(home, 'config.shared.toml')
  const last = await inspect(copy)
  if (last?.isSymbolicLink()) throw new Error('The destination config.toml is a link')
  const own = old?.isFile() ? await Promise.all([readFile(dest, 'utf8'), last?.isFile() ? readFile(copy, 'utf8') : '']) : undefined
  await copyFile(source, dest, true, data => own ? Buffer.from(mergePlugins(data.toString(), ...own)) : data)
  await copyFile(source, copy, true)
  return 'copied'
}

export const allowed = {
  claude: ['settings.json', 'CLAUDE.md', 'agents', 'commands', 'skills', 'plugins'],
  antigravity: ['.gitconfig', '.config/git', '.ssh']
}

export async function linkConfig(provider: keyof typeof allowed, sourceHome: string, home: string, entry: string) {
  if (!allowed[provider].includes(entry)) throw new Error('This item cannot be shared')
  const source = join(sourceHome, entry)
  const dest = join(home, entry)
  const resolved = await configSource(source)
  if (!resolved) return false
  const { info: stat, target } = resolved
  if (provider === 'antigravity' && entry !== '.ssh' && /[\\/]\.ssh(?:[\\/]|$)/i.test(target)) {
    throw new Error('SSH cannot be shared through Git configuration')
  }
  if (provider === 'antigravity' && (entry === '.gitconfig' ? !stat.isFile() : !stat.isDirectory())) {
    throw new Error('Invalid agy configuration item type')
  }
  if (!stat.isFile() && !stat.isDirectory()) throw new Error('The source must be a regular file or directory')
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
  if (!allowed.antigravity.includes(entry)) throw new Error('Invalid configuration item')
  const dest = join(home, entry)
  if (!(await inspect(dirname(dest)))?.isDirectory() || !(await inspect(dest))?.isSymbolicLink()) return
  const source = join(homedir(), entry)
  if (await inspect(source) && await readlink(dest) === await realpath(source)) await unlink(dest)
}

// Chỉ cho phép xóa đúng thư mục UUID trong root hiện tại, không đi qua symlink.
export async function removeAccountHome(root: string, account: Account) {
  if (account.isSystemDefault) throw new Error('The default home folder cannot be deleted')
  const path = accountPath(root, account.provider, account.id)
  if (path !== account.homeDir) throw new Error('The home folder is outside the current managed directory')
  for (const dir of [root, dirname(path), path]) {
    const info = await inspect(dir)
    if (!info) return
    if (!info.isDirectory()) throw new Error('Cannot delete the home folder through a link')
  }
  await rm(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}
