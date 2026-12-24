import { commands, Range, Uri, ViewColumn } from 'vscode'
import { resolveLink } from './safePath'

/** `allow` asks the user about a file outside the open folders. */
export async function openLink(value: string, cwd: string, folders: string[], allow: (path: string) => Promise<boolean>) {
  const target = await resolveLink(value, cwd, folders)
  if (!target) throw Error('path')
  const { path, line, column } = target
  if (target.outside && !await allow(path)) return
  await commands.executeCommand('vscode.open', Uri.file(path), { viewColumn: ViewColumn.One, selection: new Range(line, column, line, column) })
}
