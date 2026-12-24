import { lstat, readFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { exec } from '../core/exec'
import { inside, realFolder } from '../core/safePath'
import type { ToolDiff } from './model'

const fileLimit = 256 * 1024
const entryLimit = 300
export const diffLimit = 30

/** A file that differs from the last commit. `text` is missing for binary and large files. */
interface Entry { stamp: string; text?: string; time?: number; added: boolean }
/** `time` says when the file changed. A deleted file has none. */
export type FileChange = ToolDiff & { time?: number }

async function read(path: string) {
  const info = await lstat(path).catch(() => undefined)
  if (!info) return { stamp: 'gone', text: '', time: undefined }
  if (!info.isFile()) return
  const stamp = [info.mtimeMs, info.size, info.ino].join(':')
  const data = info.size <= fileLimit ? await readFile(path) : undefined
  // Unlike the time of the content, this one is also new for a file that was copied or moved here.
  return { stamp, time: info.ctimeMs, text: !data || data.includes(0) ? undefined : data.toString() }
}

async function git(cwd: string, args: string[], input?: string) {
  const { code, stdout } = await exec('git', ['-c', 'core.fsmonitor=false', ...args],
    { cwd, env: { GIT_OPTIONAL_LOCKS: '0' }, timeoutMs: 4000, input })
  return { code, stdout: code === 0 ? stdout : undefined }
}

const lines = (text: string) => text.replaceAll('\r\n', '\n')

/** The edits that the last commit has, or that are gone from the disk. `edits` go from old to new, with paths in `cwd`. */
export async function settledEdits<T extends ToolDiff>(cwd: string, edits: T[]): Promise<T[]> {
  if (!edits.length) return []
  const files = new Map<string, T[]>()
  for (const edit of edits) {
    const path = relative(cwd, edit.path).split(sep).join('/')
    files.set(path, [...files.get(path) ?? [], edit])
  }
  const [prefix, status, ignored] = await Promise.all([git(cwd, ['rev-parse', '--show-prefix']),
    git(cwd, ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--no-renames', '--', '.']),
    git(cwd, ['check-ignore', '-z', '--stdin'], [...files.keys()].join('\0'))])
  // Without a repository nothing is ever committed. `check-ignore` ends with 1 if it ignores none of the files.
  if (prefix.stdout === undefined || status.stdout === undefined || (ignored.code !== 0 && ignored.code !== 1)) return []
  const inFolder = prefix.stdout.replace(/\r?\n$/, '').length
  const dirty = status.stdout.split('\0').filter(Boolean).map(row => row.slice(3 + inFolder))
  // Git never commits an ignored file, and shows another repository inside this one only as a folder.
  const open = new Set([...dirty, ...ignored.stdout?.split('\0') ?? []]), folders = dirty.filter(path => path.endsWith('/'))
  const result = await Promise.all([...files].map(async ([path, own]) => {
    if (folders.some(folder => path.startsWith(folder))) return []
    if (!open.has(path)) return own
    if (!dirty.includes(path)) return []
    const head = (await git(cwd, ['show', 'HEAD:./' + path])).stdout
    if (head === undefined) return []
    // The file has newer changes. A CLI can report only a part of the file, so look for its text in the commit.
    // shortcut: an edit that was changed again by hand before the commit stays in the list until the file is clean, compare single lines if that disturbs
    const text = lines(head)
    const last = own.map(({ oldText, newText }) => {
      const before = lines(oldText), after = lines(newText)
      return text.includes(after) && (after.includes(before) || !text.includes(before))
    }).lastIndexOf(true)
    return own.slice(0, last + 1)
  }))
  return result.flat()
}

/**
 * Finds what a shell command changed, because a CLI reports only the changes of its own edit tools.
 * It asks Git which files differ from the last commit and never writes to the repository.
 */
export class WorkingTree {
  private last?: Map<string, Entry>
  private root?: string
  /** Git gave no answer, so there are no changes any more. */
  off = false
  private queue: Promise<unknown> = Promise.resolve()

  constructor(private readonly cwd: string) {}

  /** The files that changed since the previous call. The first call only remembers the current state. */
  changes(): Promise<FileChange[]> {
    const result = this.queue.then(() => this.off ? [] : this.compare()).catch((): FileChange[] => {
      // Not a repository, no Git, or a repository that is too slow to ask after each command.
      this.off = true
      this.last = undefined
      return []
    })
    this.queue = result
    return result
  }

  private async git(...args: string[]) { return (await git(this.cwd, args)).stdout }

  private async status() {
    this.root ??= (await this.git('rev-parse', '--show-toplevel'))?.replace(/\r?\n$/, '')
    const output = this.root && await this.git('status', '--porcelain=v1', '-z', '--untracked-files=all', '--no-renames', '--', '.')
    if (output === undefined || !this.root) throw new Error('git')
    const rows = output.split('\0').filter(Boolean)
    if (rows.length > entryLimit) return
    const entries = new Map<string, Entry>()
    for (const row of rows) {
      const path = join(this.root, row.slice(3))
      const file = await read(path)
      if (file) entries.set(path, { ...file, added: /[?A]/.test(row.slice(0, 2)) })
    }
    return entries
  }

  private async committed(path: string) {
    const text = await this.git('show', 'HEAD:' + relative(this.root!, path).split(sep).join('/')) ?? ''
    return text.length > fileLimit || text.includes('\0') ? undefined : text
  }

  private async compare() {
    const before = this.last, after = this.last = await this.status()
    if (!before || !after) return []
    const folder = await realFolder(this.cwd)
    const result: FileChange[] = []
    for (const path of new Set([...before.keys(), ...after.keys()])) {
      const old = before.get(path), now = after.get(path)
      if (old?.stamp === now?.stamp || !inside(folder, path)) continue
      let oldText = old ? old.text : now!.added ? '' : await this.committed(path)
      // A file that left the list was committed, restored or removed.
      const current = now ?? await read(path), newText = current?.text
      if (oldText === undefined || newText === undefined) continue
      if (newText.includes('\r\n') && !oldText.includes('\r\n')) oldText = oldText.replaceAll('\n', '\r\n')
      if (oldText !== newText) result.push({ path: join(this.cwd, relative(folder, path)), oldText, newText, time: current?.time })
      if (result.length === diffLimit) break
    }
    return result
  }
}
