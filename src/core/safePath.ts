import { realpath, stat } from 'node:fs/promises'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { fileLinks } from './links'

export function inside(root: string, path: string) {
  const rel = relative(root, path)
  return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep)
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
