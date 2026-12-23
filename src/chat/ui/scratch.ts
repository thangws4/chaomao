import { randomUUID } from 'node:crypto'
import { EventEmitter, FilePermission, FileSystemError, FileType, TabInputText, TabInputTextDiff, Uri, window, workspace, type FileChangeEvent } from 'vscode'

export const scratchScheme = 'agent-accounts-edit'

/** Texts that the user edits in an editor tab. They exist only in memory. */
export class Scratch {
  private readonly files = new Map<string, { text: Uint8Array; time: number; readonly: boolean }>()
  private readonly changed = new EventEmitter<FileChangeEvent[]>()
  private readonly provider
  private readonly tabs

  /** `closed` runs after the user has closed the tab of a text. */
  constructor(closed: (uri: Uri) => void) {
    const find = (uri: Uri) => {
      const file = this.files.get(uri.path)
      if (!file) throw FileSystemError.FileNotFound(uri)
      return file
    }
    const refuse = () => { throw FileSystemError.NoPermissions() }
    this.provider = workspace.registerFileSystemProvider(scratchScheme, {
      onDidChangeFile: this.changed.event, watch: () => ({ dispose() {} }),
      stat: uri => {
        const { text, time, readonly } = find(uri)
        return { type: FileType.File, ctime: 0, mtime: time, size: text.length, ...(readonly && { permissions: FilePermission.Readonly }) }
      },
      readFile: uri => find(uri).text,
      writeFile: (uri, text) => {
        const file = find(uri)
        if (file.readonly) refuse()
        this.files.set(uri.path, { ...file, text, time: file.time + 1 })
      },
      readDirectory: () => [], createDirectory: refuse, delete: refuse, rename: refuse
    }, { isCaseSensitive: true })
    this.tabs = window.tabGroups.onDidChangeTabs(event => {
      for (const { input } of event.closed) {
        const uri = input instanceof TabInputTextDiff ? input.modified : input instanceof TabInputText ? input.uri : undefined
        // Moving a tab to another group also closes it in the first one.
        if (uri?.scheme === scratchScheme && this.files.has(uri.path) && !this.find(uri).length) closed(uri)
      }
    })
  }

  add(name: string, text: string, readonly = false) {
    const uri = Uri.from({ scheme: scratchScheme, path: '/' + randomUUID() + '/' + name })
    this.files.set(uri.path, { text: Buffer.from(text), time: 1, readonly })
    return uri
  }

  private find(uri: Uri) {
    return window.tabGroups.all.flatMap(group => group.tabs).filter(({ input }) =>
      (input instanceof TabInputTextDiff ? input.modified : input instanceof TabInputText ? input.uri : undefined)?.path === uri.path)
  }

  private document(uri: Uri) {
    return workspace.textDocuments.find(doc => doc.uri.scheme === scratchScheme && doc.uri.path === uri.path)
  }

  /** The current text, also when it is not saved. */
  text(uri: Uri) {
    return (this.document(uri)?.getText() ?? Buffer.from(this.files.get(uri.path)?.text ?? '').toString()).replaceAll('\r\n', '\n')
  }

  /** Closes the tab without a question about unsaved changes. */
  async close(uri: Uri) {
    const doc = this.document(uri)
    if (doc?.isDirty) await doc.save()
    const tabs = this.find(uri)
    if (tabs.length) await window.tabGroups.close(tabs)
  }

  forget(uri: Uri) { this.files.delete(uri.path) }

  dispose() {
    this.tabs.dispose()
    this.provider.dispose()
    this.changed.dispose()
    this.files.clear()
  }
}
