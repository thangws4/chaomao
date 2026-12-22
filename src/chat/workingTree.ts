import { lstat, readFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { exec } from '../core/exec'
import { inside, realFolder } from '../core/safePath'
import type { ToolDiff } from './model'

const fileLimit = 256 * 1024
const entryLimit = 300
const diffLimit = 30

/** A file that differs from the last commit. `text` is missing for binary and large files. */
interface Entry { stamp: string; text?: string; added: boolean }

async function read(path: string) {
  const info = await lstat(path).catch(() => undefined)
  if (!info) return { stamp: 'gone', text: '' }
  if (!info.isFile()) return
  const stamp = [info.mtimeMs, info.size, info.ino].join(':')
  const data = info.size <= fileLimit ? await readFile(path) : undefined
  return { stamp, text: !data || data.includes(0) ? undefined : data.toString() }
}

/**
 * Finds what a shell command changed, because a CLI reports only the changes of its own edit tools.
 * It asks Git which files differ from the last commit and never writes to the repository.
 */
export class WorkingTree {
  private last?: Map<string, Entry>
  private root?: string
  private off = false
  private queue: Promise<unknown> = Promise.resolve()

  constructor(private readonly cwd: string) {}

  /** The files that changed since the previous call. The first call only remembers the current state. */
  changes(): Promise<ToolDiff[]> {
    const result = this.queue.then(() => this.off ? [] : this.compare()).catch((): ToolDiff[] => {
      // Not a repository, no Git, or a repository that is too slow to ask after each command.
      this.off = true
      this.last = undefined
      return []
    })
    this.queue = result
    return result
  }

  private async git(...args: string[]) {
    const { code, stdout } = await exec('git', ['-c', 'core.fsmonitor=false', ...args],
      { cwd: this.cwd, env: { GIT_OPTIONAL_LOCKS: '0' }, timeoutMs: 4000 })
    return code === 0 ? stdout : undefined
  }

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
    const result: ToolDiff[] = []
    for (const path of new Set([...before.keys(), ...after.keys()])) {
      const old = before.get(path), now = after.get(path)
      if (old?.stamp === now?.stamp || !inside(folder, path)) continue
      let oldText = old ? old.text : now!.added ? '' : await this.committed(path)
      // A file that left the list was committed, restored or removed.
      const newText = now ? now.text : (await read(path))?.text
      if (oldText === undefined || newText === undefined) continue
      if (newText.includes('\r\n') && !oldText.includes('\r\n')) oldText = oldText.replaceAll('\n', '\r\n')
      if (oldText !== newText) result.push({ path: join(this.cwd, relative(folder, path)), oldText, newText })
      if (result.length === diffLimit) break
    }
    return result
  }
}
