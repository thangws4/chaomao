import type { FileAttachment, HistoryEntry } from '../protocol'
import { index, item, key } from '../validation'

export type UiReply =
  | { type: 'submitted'; tab: string; accepted: boolean }
  | { type: 'files'; tab: string; query: string; files: FileAttachment[] }
  | { type: 'history'; tab: string; entries: HistoryEntry[] }
  | { type: 'selection'; tab: string; text: string }
  | { type: 'editor'; tab: string; file?: FileAttachment }
  | { type: 'settings'; enterToSend: boolean; editorContext: boolean }

export type UiMessage =
  | { type: 'link'; tab: string; value: string }
  | { type: 'openDiff'; tab: string; id: string; index: number }
  | { type: 'insert'; tab: string; text: string }
  | { type: 'copy'; tab: string; text: string }
  | { type: 'files'; tab: string; query: string }
  | { type: 'history'; tab: string }
  | { type: 'load'; tab: string; id: string }

// The shared validator has already checked the tab key.
export function validateUi(m: Record<string, unknown>, count: number) {
  switch (m.type) {
    case 'history': return count === 2
    case 'load': return count === 3 && key(m.id)
    case 'copy': case 'insert': return count === 3 && typeof m.text === 'string' && !!m.text && m.text.length <= 100000
    case 'files': return count === 3 && typeof m.query === 'string' && m.query.length <= 256 && !/\p{Cc}/u.test(m.query)
    case 'link': return count === 3 && typeof m.value === 'string' && m.value.length <= 4096
    case 'openDiff': return count === 4 && item(m.id) && index(m.index)
    default: return false
  }
}
