import { Position, Range, Uri, ViewColumn, window } from 'vscode'
import { resolveLink } from './safePath'

export async function openLink(value: string, cwd: string, folders: string[]) {
  const target = await resolveLink(value, cwd, folders)
  if (!target) throw Error('path')
  const point = new Position(target.line, target.column)
  await window.showTextDocument(Uri.file(target.path), { viewColumn: ViewColumn.One, selection: new Range(point, point) })
}
