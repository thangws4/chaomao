import { createHash } from 'node:crypto'
import { commands, EventEmitter, FileSystemError, FileType, TabInputCustom, Uri, ViewColumn, window, workspace, type FileChangeEvent } from 'vscode'

export const viewerScheme = 'agent-accounts-image'

/** Opens pictures of the chat in the image editor of VS Code, which has more room and can zoom. */
export class Viewer {
  /** By path, because VS Code can add a version to the query. */
  private readonly contents = new Map<string, Uint8Array>()
  private readonly changed = new EventEmitter<FileChangeEvent[]>()
  private readonly provider
  private readonly closed = window.tabGroups.onDidChangeTabs(({ closed }) => {
    for (const { input } of closed) if (input instanceof TabInputCustom) this.contents.delete(input.uri.path)
  })

  constructor() {
    const read = (uri: Uri) => {
      const bytes = this.contents.get(uri.path)
      if (!bytes) throw FileSystemError.FileNotFound(uri)
      return bytes
    }
    const refuse = () => { throw FileSystemError.NoPermissions() }
    this.provider = workspace.registerFileSystemProvider(viewerScheme, {
      onDidChangeFile: this.changed.event, watch: () => ({ dispose() {} }),
      stat: uri => ({ type: FileType.File, ctime: 0, mtime: 0, size: read(uri).length }), readFile: read,
      readDirectory: () => [], createDirectory: refuse, writeFile: refuse, delete: refuse, rename: refuse
    }, { isReadonly: true })
  }

  async open(src: string, label: string) {
    const [head, data] = [src.slice(0, src.indexOf(',')), src.slice(src.indexOf(',') + 1)]
    const bytes = head.endsWith(';base64') ? Buffer.from(data, 'base64') : Buffer.from(decodeURIComponent(data))
    const extension = '.' + /^data:image\/(\w+)/.exec(head)![1]
    const name = label.replace(/[\\/:*?"<>|\p{Cc}\p{Cf}]/gu, ' ').trim().slice(0, 80) || 'image'
    // The same picture gets the same address, so a second click shows the open tab again.
    const uri = Uri.from({ scheme: viewerScheme, path: '/' + createHash('sha256').update(bytes).digest('hex').slice(0, 8) +
      '/' + (name.toLowerCase().endsWith(extension) ? name : name + extension) })
    this.contents.set(uri.path, bytes)
    await commands.executeCommand('vscode.openWith', uri, 'imagePreview.previewEditor', ViewColumn.One)
  }

  dispose() {
    this.closed.dispose()
    this.provider.dispose()
    this.changed.dispose()
    this.contents.clear()
  }
}
