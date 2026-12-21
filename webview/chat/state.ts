import type { ChatItem } from '../../src/chat/model'
import { applyPatch, type Attachment, type FileAttachment, type HistoryEntry, type HostMessage, type Tab } from '../../src/chat/protocol'

import { busy, Clocks, lastItem } from './reader'

export class Conversation {
  clocks = new Clocks()
  foldRevision = 0
  folds = new Map<string, boolean>()
  anchor?: number
  scroll = 0
  target?: string
  remind = false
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
      const previous = this.tabs
      this.tabs = message.tabs
      this.active = message.active
      const ids = new Set(this.tabs.map(t => t.id))
      for (const tab of this.sessions.keys()) if (!ids.has(tab)) this.sessions.delete(tab)
      for (const id of ids) {
        if (!this.sessions.has(id)) this.sessions.set(id, new Conversation())
        const session = this.sessions.get(id)!
        if (message.type === 'snapshot') session.items = []
        if (message.type === 'snapshot' || id !== this.active || previous.find(t => t.id === id)?.status === 'starting')
          session.announcement = undefined
      }
      for (const patch of message.patches) {
        const session = this.sessions.get(patch.tab)
        if (!session) continue
        session.items = applyPatch(session.items, patch)
      }
      for (const tab of this.tabs) {
        const session = this.sessions.get(tab.id)!
        const changes = message.patches.filter(p => p.tab === tab.id).flatMap(p => p.items)
        const running = busy(tab.status)
        session.clocks.observe(session.items, changes, running, message.type === 'snapshot')
        const before = previous.find(t => t.id === tab.id)?.status
        if (message.type === 'patch' && tab.id === this.active && before && before !== 'starting' && !running) {
          const done = lastItem(changes, item => item.kind === 'assistant' && !item.streaming)
          if (done) session.announcement = done
          else if (busy(before)) {
            const last = lastItem(session.items, i => i.kind === 'user' || i.kind === 'assistant')
            if (last?.kind === 'assistant') session.announcement = last
          }
        }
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
            session.remind = false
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
