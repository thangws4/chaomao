import { l10n, Position, Range, Uri, window, workspace, WorkspaceEdit } from 'vscode'
import type { HostIO } from './host'

export const folders = () => workspace.workspaceFolders?.filter(f => ['file', 'vscode-remote'].includes(f.uri.scheme))
  .map(f => f.uri.fsPath) ?? []

export const workspaceIO: HostIO = {
  async confirm(action, detail) {
    const allow = l10n.t('Cho phép một lần')
    const question = action === 'write' ? l10n.t('Cho phép ghi tệp?') : l10n.t('Cho phép chạy lệnh với quyền của bạn?')
    return await window.showWarningMessage(question, { modal: true, detail }, allow) === allow
  },
  async read(path) {
    const uri = Uri.file(path)
    const open = workspace.textDocuments.find(doc => doc.uri.toString() === uri.toString())
    return open?.getText() ?? new TextDecoder('utf-8', { fatal: true }).decode(await workspace.fs.readFile(uri))
  },
  async write(path, content, signal) {
    const uri = Uri.file(path)
    const edit = new WorkspaceEdit()
    const info = await Promise.resolve(workspace.fs.stat(uri)).catch(error => {
      if (error.code !== 'FileNotFound') throw error
    })
    if (info) {
      const doc = await workspace.openTextDocument(uri)
      edit.replace(uri, new Range(new Position(0, 0), doc.lineAt(doc.lineCount - 1).range.end), content)
    } else {
      edit.createFile(uri)
      edit.insert(uri, new Position(0, 0), content)
    }
    signal.throwIfAborted()
    if (!await workspace.applyEdit(edit)) throw Error('write')
  }
}
