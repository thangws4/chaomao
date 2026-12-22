import { randomUUID } from 'node:crypto'
import { basename } from 'node:path'
import { commands, Uri, ViewColumn, window, workspace } from 'vscode'
import type { ToolDiff } from '../model'

export class Diffs {
  private readonly contents = new Map<string, string>()
  private readonly provider = workspace.registerTextDocumentContentProvider('agent-accounts-diff', {
    provideTextDocumentContent: uri => this.contents.get(uri.toString())
  })
  private readonly closed = workspace.onDidCloseTextDocument(doc => this.contents.delete(doc.uri.toString()))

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

  async open(diff: ToolDiff) {
    const name = basename(diff.path)
    const uri = (text: string) => {
      const key = Uri.from({ scheme: 'agent-accounts-diff', path: '/' + randomUUID() + '/' + name })
      this.contents.set(key.toString(), text)
      return key
    }
    const before = uri(diff.oldText), after = uri(diff.newText)
    try {
      await commands.executeCommand('vscode.diff', before, after, name, { viewColumn: ViewColumn.One })
    } catch (error) {
      for (const key of [before, after]) this.contents.delete(key.toString())
      throw error
    }
  }

  dispose() {
    this.closed.dispose()
    this.provider.dispose()
    this.contents.clear()
  }
}
