import { randomUUID } from 'node:crypto'
import { basename } from 'node:path'
import { commands, Uri, ViewColumn, window, workspace } from 'vscode'
import type { Edit } from '../changes'
import type { ToolDiff } from '../model'

export class Diffs {
  private readonly contents = new Map<string, string>()
  private readonly provider = workspace.registerTextDocumentContentProvider('agent-accounts-diff', {
    provideTextDocumentContent: uri => this.contents.get(uri.toString())
  })
  /** What each open page shows. */
  private readonly edits = new Map<string, Edit>()
  private readonly closed = workspace.onDidCloseTextDocument(doc => this.forget(doc.uri))

  /** Shows text in a read-only editor tab. */
  async show(name: string, text: string) {
    const key = Uri.from({ scheme: 'agent-accounts-diff', path: '/' + randomUUID() + '/' + name })
    this.contents.set(key.toString(), text)
    try { await window.showTextDocument(key, { viewColumn: ViewColumn.One }) }
    catch (error) {
      this.contents.delete(key.toString())
      throw error
    }
  }

  edit(uri: Uri) { return this.edits.get(uri.toString()) }

  private forget(uri: Uri) {
    this.contents.delete(uri.toString())
    this.edits.delete(uri.toString())
  }

  /** `position` is the place of the change in its list, for the title. */
  async open(diff: ToolDiff, edit: Edit, position = '') {
    const name = basename(diff.path)
    const uri = (text: string) => {
      const key = Uri.from({ scheme: 'agent-accounts-diff', path: '/' + randomUUID() + '/' + name })
      this.contents.set(key.toString(), text)
      this.edits.set(key.toString(), edit)
      return key
    }
    const before = uri(diff.oldText), after = uri(diff.newText)
    try {
      await commands.executeCommand('vscode.diff', before, after, name + position, { viewColumn: ViewColumn.One })
    } catch (error) {
      for (const key of [before, after]) this.forget(key)
      throw error
    }
  }

  dispose() {
    this.closed.dispose()
    this.provider.dispose()
    this.contents.clear()
    this.edits.clear()
  }
}
