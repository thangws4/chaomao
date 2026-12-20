import { createHash } from 'node:crypto'
import { window, type WebviewPanel } from 'vscode'
import type { Account } from '../core/types'
import { restoreState } from './state'
import { viewType } from './panel'

// Only this opaque reference is persisted. Never store command lines,
// terminal contents, paths or credentials in webview state.
export function reference(id: string) {
  return createHash('sha256').update(id).digest('hex')
}

export function serializer(accounts: () => Account[], restore: (panel: WebviewPanel, state: ReturnType<typeof restoreState>) => void) {
  return window.registerWebviewPanelSerializer(viewType, {
    async deserializeWebviewPanel(panel, state: unknown) {
      restore(panel, restoreState(state, new Map(accounts().map(a => [reference(a.id), a.id]))))
    }
  })
}
