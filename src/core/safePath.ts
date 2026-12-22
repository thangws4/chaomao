import { constants } from 'node:fs'
import { lstat, open, realpath, stat } from 'node:fs/promises'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { fileLinks } from './links'

export function inside(root: string, path: string) {
  const rel = relative(root, path)
  return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep)
}

/** The folder without links. A CLI records this path, also when the user opened the folder through a link. */
export const realFolder = (path: string) => realpath(path).catch(() => path)

/** Opens a file for reading, but does not follow a link or block on a pipe that another process put there. */
export async function openPlain(path: string) {
  // Windows has no O_NOFOLLOW.
  if (!constants.O_NOFOLLOW && (await lstat(path)).isSymbolicLink()) throw new Error('ELOOP')
  return open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
}

export async function safePath(value: string, cwd: string, folders: string[]) {
  if (!value || /\p{Cc}/u.test(value) || (process.platform === 'win32' && /:/.test(value.replace(/^[a-z]:/i, '')))) return
  const requested = resolve(cwd, value)
  for (const root of [cwd, ...folders]) {
    if (!inside(root, requested)) continue
    const dir = await realpath(root).catch(() => undefined)
    if (!dir) continue
    const path = await realpath(requested).catch(() => undefined)
    if (path && inside(dir, path) && (await stat(path)).isFile()) return path
  }
}

export async function resolveLink(value: string, cwd: string, folders: string[]) {
  const link = fileLinks(value)[0]
  if (!link || link.value !== value) return
  const path = await safePath(link.path, cwd, folders)
  if (path) return { path, line: link.line - 1, column: link.column - 1 }
}
