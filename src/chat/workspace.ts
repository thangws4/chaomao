import { workspace } from 'vscode'

export const folders = () => workspace.workspaceFolders?.filter(f => ['file', 'vscode-remote'].includes(f.uri.scheme))
  .map(f => f.uri.fsPath) ?? []
