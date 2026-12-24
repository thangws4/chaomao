import { constants, realpathSync } from 'node:fs'
import { lstat, open, realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileLinks } from './links'

export function inside(root: string, path: string) {
  const rel = relative(root, path)
  return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep)
}

/** The folder without links. A CLI records this path, also when the user opened the folder through a link. */
export const realFolder = (path: string) => realpath(path).catch(() => path)

/** The place in `root` of a path that a CLI gives without the links of that folder. Other paths stay the same. */
export function viaFolder(root: string, path: string) {
  if (!isAbsolute(path) || inside(root, path)) return path
  let folder = root
  try { folder = realpathSync(root) } catch { /* The folder is gone. */ }
  return inside(folder, path) ? join(root, relative(folder, path)) : path
}

/** Opens a file for reading, but does not follow a link or block on a pipe that another process put there. */
export async function openPlain(path: string) {
  // Windows has no O_NOFOLLOW.
  if (!constants.O_NOFOLLOW && (await lstat(path)).isSymbolicLink()) throw new Error('ELOOP')
  return open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
}

const unusable = (path: string) => !path || /\p{Cc}/u.test(path) || (process.platform === 'win32' && /:/.test(path.replace(/^[a-z]:/i, '')))

export async function safePath(value: string, cwd: string, folders: string[]) {
  if (unusable(value)) return
  for (const root of [cwd, ...folders]) {
    const requested = viaFolder(root, resolve(cwd, value))
    if (!inside(root, requested)) continue
    const dir = await realpath(root).catch(() => undefined)
    if (!dir) continue
    const path = await realpath(requested).catch(() => undefined)
    if (path && inside(dir, path) && (await stat(path)).isFile()) return path
  }
}

/** The real place of a file that a complete path names, anywhere on this computer. Only the user may open it, never an agent. */
export async function outsidePath(value: string) {
  const full = value.replace(/^~(?=[\\/])/, homedir)
  // Only looking at a network path can already send the sign-in of the user to that server.
  const refused = (path: string) => unusable(path) || !isAbsolute(path) || /^[\\/]{2}/.test(path)
  if (refused(full)) return
  const path = await realpath(full).catch(() => undefined)
  if (path && !refused(path) && (await stat(path)).isFile()) return path
}

export async function resolveLink(value: string, cwd: string, folders: string[]):
  Promise<{ path: string; line: number; column: number; outside?: boolean } | undefined> {
  const link = fileLinks(value)[0]
  if (!link || link.value !== value) return
  const path = await safePath(link.path, cwd, folders), place = { line: link.line - 1, column: link.column - 1 }
  // The editor knows the file by the folder that the user opened.
  if (path) return { path: [cwd, ...folders].map(root => viaFolder(root, path)).find(place => place !== path) ?? path, ...place }
  const outside = await outsidePath(link.path)
  if (outside) return { path: outside, ...place, outside: true }
}
