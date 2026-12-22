import { Uri, workspace } from 'vscode'

/** The page that draws Mermaid diagrams in a sandbox, for a webview with this nonce. Empty if it cannot be read. */
export function diagramAsset(dist: Uri, nonce: string) {
  return Promise.resolve(workspace.fs.readFile(Uri.joinPath(dist, 'diagram.html'))).then(
    bytes => new TextDecoder().decode(bytes).replaceAll('__DIAGRAM_NONCE__', nonce), () => '')
}
