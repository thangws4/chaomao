import { commands, Range, Uri, ViewColumn } from 'vscode'
import { resolveLink } from './safePath'

export async function openLink(value: string, cwd: string, folders: string[]) {
  const target = await resolveLink(value, cwd, folders)
  if (!target) throw Error('path')
  const { path, line, column } = target
  await commands.executeCommand('vscode.open', Uri.file(path), { viewColumn: ViewColumn.One, selection: new Range(line, column, line, column) })
}
