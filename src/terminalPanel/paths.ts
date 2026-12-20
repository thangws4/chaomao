import { realpath, stat } from 'node:fs/promises'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { quoteArgv, type shellKind } from '../core/terminalManager'
import type { ProviderId } from '../core/types'
import { fileLinks } from './links'

function inside(dir: string, target: string) {
  const rel = relative(dir, target)
  return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep)
}

export async function resolveLink(value: string, cwd: string, folders: string[]) {
  const link = fileLinks(value)[0]
  if (!link || link.value !== value || /[\p{Cc}]/u.test(value)) return
  const requested = resolve(cwd, link.path)
  const roots = [cwd, ...folders].map(root => resolve(root))
  if (!roots.some(root => inside(root, requested))) return
  const target = await realpath(requested)
  for (const root of roots) {
    const dir = await realpath(root).catch(() => undefined)
    if (dir && inside(dir, target) && (await stat(target)).isFile()) {
      return { path: target, line: link.line - 1, column: link.column - 1 }
    }
  }
}

export function quoteDrop(paths: string[], kind: ReturnType<typeof shellKind>) {
  if (paths.some(p => !isAbsolute(p))) throw Error('Invalid path')
  const args = quoteArgv(paths, kind)
  return kind === 'powershell' ? args.slice(2) : args
}

export function selectionText(provider: ProviderId, file: string, cwd: string, start: number, end: number, endColumn: number) {
  if (/[\p{Cc}\u2028\u2029]/u.test(file)) throw Error('Invalid path')
  const path = inside(cwd, file) ? relative(cwd, file) : file
  const last = end > start && !endColumn ? end : end + 1
  return provider === 'claude' ? `@${path}#L${start+1}-${last}` : `${path}:${start+1}-${last}`
}
