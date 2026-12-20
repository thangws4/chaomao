import { createHash } from 'node:crypto'
import { window, type WebviewPanel } from 'vscode'
import type { Account } from '../core/types'
import { viewType } from './panel'

// Only this opaque reference is persisted. Never store command lines,
// terminal contents, paths or credentials in webview state.
export function reference(id: string) {
  return createHash('sha256').update(id).digest('hex')
}

export function serializer(accounts: () => Account[], restore: (panel: WebviewPanel, id?: string) => void) {
  return window.registerWebviewPanelSerializer(viewType, {
    async deserializeWebviewPanel(panel, state: unknown) {
      const key = (state as { reference?: unknown } | undefined)?.reference
      restore(panel, accounts().find(a => reference(a.id) === key)?.id)
    }
  })
}
