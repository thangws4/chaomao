import { lstat, realpath, stat } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileLinks } from './links'

export function inside(root: string, path: string) {
  const rel = relative(root, path)
  return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep)
}

// Never treat a dangling symlink as a new file. Return only canonical paths.
export async function safePath(value: string, cwd: string, folders: string[], kind: 'file' | 'write' | 'directory') {
  if (!value || /\p{Cc}/u.test(value) || (process.platform === 'win32' && /:/.test(value.replace(/^[a-z]:/i, '')))) return
  const requested = resolve(cwd, value)
  for (const root of [cwd, ...folders]) {
    if (!inside(root, requested)) continue
    const dir = await realpath(root).catch(() => undefined)
    if (!dir) continue
    const exists = await lstat(requested).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error
    })
    if (!exists) {
      if (kind !== 'write') return
      const parent = await realpath(dirname(requested))
      if (inside(dir, parent)) return join(parent, basename(requested))
      continue
    }
    const path = await realpath(requested)
    if (!inside(dir, path)) continue
    const info = await stat(path)
    if (kind === 'directory' ? info.isDirectory() : info.isFile()) return path
  }
}

export async function resolveLink(value: string, cwd: string, folders: string[]) {
  const link = fileLinks(value)[0]
  if (!link || link.value !== value) return
  const path = await safePath(link.path, cwd, folders, 'file')
  if (path) return { path, line: link.line - 1, column: link.column - 1 }
}
