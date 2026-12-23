import { lstat, mkdir, readFile, realpath, stat, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { inside, safePath } from '../core/safePath'
import type { ToolDiff } from './model'

/** A file before a change and after it, both complete and with LF line ends. */
export interface FileEdit { path: string; before: string; after: string }

const fileLimit = 1024 * 1024
const lines = (text: string) => text.replaceAll('\r\n', '\n')

/** The real place of a file in the project. A file that does not exist yet has no `text`. */
async function read(path: string, cwd: string, folders: string[]) {
  const found = await safePath(path, cwd, folders)
  if (found) {
    if ((await stat(found)).size > fileLimit) return
    const text = (await readFile(found)).toString()
    // The editor removes a byte order mark, so the result would not match the file.
    return text.includes('\0') || text.startsWith('\uFEFF') ? undefined : { file: found, text }
  }
  const file = resolve(cwd, path)
  // Something else has this name, for example a link that leaves the project.
  if (await lstat(file).catch(() => undefined)) return
  for (const root of [cwd, ...folders]) {
    if (!inside(root, file)) continue
    let parent = dirname(file), real
    while (!(real = await realpath(parent).catch(() => undefined)) && parent !== dirname(parent)) parent = dirname(parent)
    if (real && inside(await realpath(root), real)) return { file, text: undefined }
  }
}

/** Some agents report the complete file and others only the part that changes. */
export function applyDiff(text: string, { oldText, newText }: Pick<ToolDiff, 'oldText' | 'newText'>, all = false) {
  const before = lines(oldText), after = lines(newText)
  if (before === text) return after
  if (!before) return text.trim() ? undefined : after
  const parts = text.split(before)
  return parts.length === 2 || (all && parts.length > 2) ? parts.join(after) : undefined
}

/** The complete files that a request would write, or nothing if one of them cannot be known exactly. */
export async function proposedEdits(diffs: ToolDiff[], all: boolean, cwd: string, folders: string[]): Promise<FileEdit[] | undefined> {
  const result = new Map<string, FileEdit>()
  for (const diff of diffs) {
    const known = result.get(resolve(cwd, diff.path))
    const found = known ? { text: known.before } : await read(diff.path, cwd, folders)
    if (!found) return
    const before = lines(found.text ?? '')
    const after = applyDiff(known?.after ?? before, diff, all)
    // An empty result can also mean that the file is deleted.
    if (after === undefined || (!after && before)) return
    result.set(resolve(cwd, diff.path), { path: diff.path, before, after })
  }
  return result.size ? [...result.values()] : undefined
}

/** Writes the files, but only if none of them has changed since the user saw it. */
export async function saveEdits(edits: FileEdit[], cwd: string, folders: string[]) {
  const targets = await Promise.all(edits.map(async edit => {
    const found = await read(edit.path, cwd, folders)
    if (!found || lines(found.text ?? '') !== edit.before) throw new Error('changed')
    return { file: found.file, text: found.text?.includes('\r\n') ? edit.after.replaceAll('\n', '\r\n') : edit.after }
  }))
  for (const { file, text } of targets) {
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, text)
  }
}
