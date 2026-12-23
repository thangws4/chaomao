import { basename } from 'node:path'
import { commands, l10n, ViewColumn, type Uri } from 'vscode'
import type { FileEdit } from '../edits'
import type { Scratch } from './scratch'

interface Entry { edit: FileEdit; before: Uri; after: Uri }

/** Shows the files of a request as diffs. The user can change the right side, or take back single changes with the arrows of VS Code. */
export class Reviews {
  private readonly entries = new Map<string, Entry[]>()

  constructor(private readonly scratch: Scratch) {}

  async open(key: string, edits: FileEdit[]) {
    const files = this.entries.get(key) ?? edits.map(edit => {
      const name = basename(edit.path)
      return { edit, before: this.scratch.add(name, edit.before, true), after: this.scratch.add(name, edit.after) }
    })
    this.entries.set(key, files)
    for (const { edit, before, after } of files) {
      await commands.executeCommand('vscode.diff', before, after, l10n.t('{0} (review)', basename(edit.path)), { viewColumn: ViewColumn.One, preview: false })
    }
  }

  /** The files as the user sees them now. `changed` says whether they differ from what the agent asked for. */
  result(key: string) {
    const files = this.entries.get(key)?.map(({ edit, after }) => ({ ...edit, proposed: edit.after, after: this.scratch.text(after) }))
    return files && { edits: files.map(({ path, before, after }) => ({ path, before, after })).filter(f => f.before !== f.after),
      changed: files.some(f => f.after !== f.proposed) }
  }

  find(uri?: Uri) {
    return [...this.entries].find(([, files]) => files.some(({ after, before }) => after.path === uri?.path || before.path === uri?.path))?.[0]
  }

  has(key: string) { return this.entries.has(key) }

  close(key: string) {
    const files = this.entries.get(key)
    if (!files) return
    this.entries.delete(key)
    void Promise.all(files.map(async ({ before, after }) => {
      await this.scratch.close(after)
      this.scratch.forget(before)
      this.scratch.forget(after)
    })).catch(() => {})
  }
}
