import type { ChatItem } from '../../src/chat/model'
import { applyPatch, type Attachment, type FileAttachment, type HistoryEntry, type HostMessage, type Tab } from '../../src/chat/protocol'

export class Conversation {
  items: ChatItem[] = []
  text = ''
  attachments: Attachment[] = []
  files?: { query: string; files: FileAttachment[] }
  entries?: HistoryEntry[]
  editor?: FileAttachment
  pending?: { length: number }
  focus = false
  error: '' | 'limit' | 'tooLong' | 'invalidImage' | 'unsupported' = ''
  reading = false
  announcement?: ChatItem
}

export class ChatState {
  tabs: Tab[] = []
  active = ''
  settings = { enterToSend: true, editorContext: true }
  readonly sessions = new Map<string, Conversation>()

  receive(message: HostMessage) {
    if (message.type === 'settings') {
      this.settings = message
    } else if (message.type === 'patch' || message.type === 'snapshot') {
      this.tabs = message.tabs
      this.active = message.active
      const ids = new Set(this.tabs.map(t => t.id))
      for (const tab of this.sessions.keys()) if (!ids.has(tab)) this.sessions.delete(tab)
      for (const id of ids) {
        if (!this.sessions.has(id)) this.sessions.set(id, new Conversation())
        if (message.type === 'snapshot') this.sessions.get(id)!.items = []
      }
      for (const patch of message.patches) {
        const session = this.sessions.get(patch.tab)
        if (!session) continue
        if (message.type === 'patch' && patch.tab === message.active) {
          for (const item of patch.items) {
            if (item.kind === 'assistant' && !item.streaming) session.announcement = item
          }
        }
        session.items = applyPatch(session.items, patch)
      }
    } else {
      const session = this.sessions.get(message.tab)
      if (!session) return
      switch (message.type) {
        case 'editor': session.editor = message.file; break
        case 'history': session.entries = message.entries; break
        case 'files':
          if (session.files?.query === message.query) session.files = message
          break
        case 'selection': {
          const text = [session.text, message.text].filter(Boolean).join('\n')
          if (text.length > 100000) session.error = 'tooLong'
          else { session.text = text; session.focus = true }
          break
        }
        case 'submitted':
          if (message.accepted && session.pending) {
            // Keep Alt+K selections received while the host was resolving files.
            session.text = session.text.slice(session.pending.length).replace(/^\n/, '')
            session.attachments = []
            session.error = ''
          }
          session.pending = undefined
          break
      }
    }
  }
}

export function trigger(text: string, cursor: number) {
  const prefix = text.slice(0, cursor)
  const match = /(?:^|\s)(@[^\s@]{0,256})$/.exec(prefix) ?? /^(\/[^\s]{0,256})$/.exec(prefix)
  if (match) return { start: cursor - match[1].length, end: cursor, kind: match[1][0], query: match[1].slice(1) }
}

export function fileName({ path, range }: FileAttachment) {
  return range ? path + ':' + range.start + (range.start === range.end ? '' : '–' + range.end) : path
}

export function imageBytes(attachments: Attachment[]) {
  return attachments.reduce((sum, item) => item.type !== 'image' ? sum :
    sum + item.data.length / 4 * 3 - (item.data.endsWith('==') ? 2 : item.data.endsWith('=') ? 1 : 0), 0)
}
