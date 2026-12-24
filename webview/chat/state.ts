import { commandQuery } from '../../src/chat/commands'
import { canMention, mentionName, mentions } from '../../src/chat/mentions'
import type { ChatItem } from '../../src/chat/model'
import type { Answer } from '../../src/chat/validation'
import type { Place, PlanComment, PluginsView } from '../../src/chat/ui/protocol'
import { applyPatch, type AgentDetail, type AgentNode, type Attachment, type ClientMessage, type FileAttachment, type HistoryEntry, type HostMessage, type Tab } from '../../src/chat/protocol'

import { busy, Clocks, lastItem, pageSize } from './reader'

// Timeline indices are local to the rendered list. Actions use the originating
// segment and the ACP model's local item index, even during history replay.
const sources = new WeakMap<ChatItem, { tab: string; id: string }>()
export function source(item: ChatItem, tab: string) {
  return sources.get(item) ?? { tab, id: item.id }
}

export class Conversation {
  welcomed = false
  panel?: 'accounts' | 'tasks' | 'handoff' | 'menu' | 'plugins' | 'bookmarks'
  plugins?: PluginsView
  branch?: string
  map?: AgentNode[]
  /** The agent whose window is open, and its latest activity. */
  agent?: string
  detail?: { id: string; detail: AgentDetail }
  /** Stop and change requests that the main agent has not finished. */
  steers = new Map<string, 'sending' | 'sent' | 'failed'>()
  /** The shape of the rendered segments. */
  layout = ''
  handoff = ''
  preview = ''
  truncated = false
  segments = new Map<string, ChatItem[]>()
  route?: string
  clocks = new Clocks()
  foldRevision = 0
  folds = new Map<string, boolean>()
  /** The number of items when the user left the newest message, or the end of an older page. */
  anchor?: number
  /** The list ends at `anchor`. If not, new messages still join it. */
  paged = false
  scroll = 0
  target?: string
  remind = false
  items: ChatItem[] = []
  text = ''
  attachments: Attachment[] = []
  /** Files that the text named before. They come back with their name, for example after cut and paste. */
  private named: FileAttachment[] = []
  /** The file that the editor shows, and the one that the user left out. */
  open?: FileAttachment
  hidden?: string
  files?: { query: string; files: FileAttachment[] }
  entries?: HistoryEntry[]
  pending?: { length: number; attachments: number }
  /** Answers that the user has not sent yet, by the source of their question. */
  answers = new Map<string, Answer[]>()
  /** Instructions that the user has not sent yet, by the source of their request. */
  notes = new Map<string, string>()
  /** Comments on plans, by the source of their request. */
  comments = new Map<string, PlanComment[]>()
  /** The limit warning that the user closed. */
  dismissed?: string
  focus = false
  error: '' | 'limit' | 'tooLong' | 'invalidImage' | 'unsupported' | 'unknownCommand' | 'busyCommand' = ''
  reading = false
  announcement?: ChatItem

  /** The places in the text that name an attached file. */
  get mentions() { return mentions(this.text, this.attachments.filter(canMention).map(mentionName)) }

  /** Changes the text. A file that it names is attached, and goes when its name goes. */
  write(text: string, known: FileAttachment[] = []) {
    const before = new Set(this.mentions.map(m => m.name))
    const files = new Map([...this.files?.files ?? [], ...this.named, ...known, ...this.attachments.filter(canMention)].map(file => [mentionName(file), file]))
    const after = new Set(mentions(text, files.keys()).map(m => m.name))
    this.text = text
    const kept = this.attachments.filter(a => !canMention(a) || !before.has(mentionName(a)) || after.has(mentionName(a)))
    const attached = new Set(kept.filter(canMention).map(mentionName))
    const added = [...after].filter(name => !attached.has(name)).slice(0, Math.max(0, 16 - kept.length)).map(name => files.get(name)!)
    if (added.length || kept.length < this.attachments.length) this.attachments = [...kept, ...added]
    this.named = [...new Map([...this.named, ...[...after].map(name => files.get(name)!)].map(file => [mentionName(file), file])).values()].slice(-50)
  }

  /** Attaches files and names those of the project at the end of the text. */
  mention(files: Attachment[]) {
    const known = new Set(this.mentions.map(m => m.name))
    const names = files.filter(canMention).map(mentionName).filter(name => !known.has(name))
    if (names.length) this.text += (this.text && !/\s$/.test(this.text) ? ' ' : '') + names.map(name => '@' + name + ' ').join('')
  }

  /** Shows the page that ends at an item, or follows the newest message. */
  page(end?: number) {
    this.paged = end !== undefined && end < this.items.length
    this.anchor = end
  }
}

/** Scrolls to an element of an item, also if its page is not shown. */
export function reveal(session: Conversation, id: string, target: string) {
  const position = Number(id), { length } = session.items, end = session.anchor ?? length
  if (position < end - pageSize || position >= (session.paged ? end : length)) session.page(Math.min(length, position + pageSize))
  session.target = target
}

export class ChatState {
  tabs: Tab[] = []
  active = ''
  enterToSend = true
  where: Place = 'side'
  private readonly saved = new WeakMap<Conversation, { text: string; attachments: Attachment[]; remind: boolean }>()
  readonly sessions = new Map<string, Conversation>()

  // VS Code can close a panel without giving it time to reply.
  sync(send: (message: ClientMessage) => void) {
    for (const { id: tab } of this.tabs) {
      const session = this.sessions.get(tab)!
      const { text, attachments, remind } = session
      const last = this.saved.get(session)
      if (last ? last.text === text && last.attachments === attachments && last.remind === remind : !text && !attachments.length) continue
      this.saved.set(session, { text, attachments, remind })
      // Do not send images again on each keystroke.
      send({ type: 'compose', tab, text, remind, ...(last?.attachments !== attachments && { attachments }) })
    }
  }

  receive(message: Exclude<HostMessage, { type: 'image' | 'paths' | 'diagram:asset' | 'plan' }>) {
    if (message.type === 'settings') {
      this.enterToSend = message.enterToSend
      this.where = message.where
    } else if (message.type === 'patch' || message.type === 'snapshot') {
      const previous = this.tabs
      this.tabs = message.tabs
      this.active = message.active
      const all = this.tabs.flatMap(t => [t, ...t.jobs?.map(j => j.branch) ?? []])
      const ids = new Set(all.map(t => t.id))
      for (const tab of this.sessions.keys()) if (!ids.has(tab)) this.sessions.delete(tab)
      for (const id of ids) {
        if (!this.sessions.has(id)) this.sessions.set(id, new Conversation())
        const session = this.sessions.get(id)!
        if (message.type === 'snapshot') session.items = []
        if (message.type === 'snapshot' || id !== this.active || previous.find(t => t.id === id)?.status === 'starting')
          session.announcement = undefined
      }
      for (const tab of all) {
        const session = this.sessions.get(tab.id)!
        if (session.route !== tab.route || (!!tab.archived && !previous.find(t => t.id === tab.id)?.archived)) {
          session.clocks = new Clocks()
          session.handoff = session.preview = ''
          session.entries = session.files = session.pending = session.panel = session.agent = session.map = session.plugins = undefined
          session.steers.clear()
          session.route = tab.route
          session.page()
          session.folds.clear()
        }
        const segments = tab.segments ?? [{ id: tab.id, label: tab.label }]
        const changes: ChatItem[] = []
        if (message.type === 'snapshot') session.segments.clear()
        const layout = JSON.stringify(segments)
        // A patch usually concerns one tab. The other tabs keep their items.
        const same = message.type === 'patch' && layout === session.layout && !message.patches.some(p => segments.some(s => s.id === p.tab))
        session.layout = layout
        const items: ChatItem[] = same ? session.items : []
        for (const segment of same ? [] : segments) {
          const patch = message.patches.find(p => p.tab === segment.id)
          const before = session.segments.get(segment.id) ?? []
          const next = patch ? applyPatch(before, patch) : before
          session.segments.set(segment.id, next)
          if (segments.length > 1 || segment.lazy) {
            const boundary: ChatItem = { id: String(items.length), kind: 'notice', boundary: true,
              lazy: segment.lazy, text: segment.label }
            sources.set(boundary, { tab: segment.id, id: '' })
            items.push(boundary)
          }
          for (const local of next) {
            const id = String(items.length)
            const prev = session.items[items.length]
            const changed = before[Number(local.id)] !== local
            const item = !changed && prev && sources.get(prev)?.tab === segment.id &&
              sources.get(prev)?.id === local.id ? prev : { ...local, id }
            if (item !== prev && item.kind === 'tool' && item.diffs) {
              item.diffs = item.diffs.map(d => ({ ...d, diffId: segment.id + '-' + d.diffId }))
            }
            sources.set(item, { tab: segment.id, id: local.id })
            items.push(item)
            if (changed) changes.push(item)
          }
        }
        session.items = items
        const running = busy(tab.status)
        session.clocks.observe(session.items, changes, running, message.type === 'snapshot')
        const earlier = previous.find(t => t.id === tab.id)
        if (earlier && earlier.header.reconnecting !== tab.header.reconnecting) session.clocks.heard()
        const before = earlier?.status
        if (!running && before && busy(before)) session.steers.clear()
        if (message.type === 'patch' && tab.id === this.active && before && before !== 'starting' && !running) {
          const done = lastItem(changes, item => item.kind === 'assistant' && !item.streaming)
          if (done) session.announcement = done
          else if (busy(before)) {
            const last = lastItem(session.items, i => i.kind === 'user' || i.kind === 'assistant' || i.kind === 'image')
            if (last?.kind === 'assistant' || last?.kind === 'image') session.announcement = last
          }
        }
      }
    } else if (message.type === 'comments') {
      // The plan can belong to an earlier part or to a task.
      const owner = this.tabs.find(t => t.route === message.tab || t.segments?.some(s => s.id === message.tab))
      this.sessions.get(owner?.id ?? message.tab)?.comments.set(message.tab + ':' + message.id, message.comments)
    } else {
      const target = this.tabs.find(t => t.route === message.tab || (t.id === message.tab &&
        (message.type === 'selection' || message.type === 'editor' || message.type === 'reveal' || message.type === 'draft' || !t.route)))
      const session = target && this.sessions.get(target.id)
      if (!session) return
      switch (message.type) {
        case 'history': session.entries = message.entries; break
        case 'map': session.map = message.nodes; break
        case 'plugins': session.plugins = message.view; break
        case 'task': if (session.agent === message.id) session.detail = message; break
        case 'steer': session.steers.set(message.id, message.accepted ? 'sent' : 'failed'); break
        case 'reveal': {
          session.branch = undefined
          if (message.part === target.route) break
          if (target.jobs?.some(job => job.id === message.part)) { session.branch = message.part; break }
          const start = session.items.find(item => item.kind === 'notice' && item.boundary && source(item, '').tab === message.part)
          if (!start) break
          session.page(Math.min(session.items.length, Number(start.id) + pageSize))
          session.target = 'item-' + start.id
          break
        }
        case 'files':
          if (session.files?.query === message.query) session.files = message
          break
        case 'selection': {
          const text = [session.text, message.text].filter(Boolean).join('\n')
          if (text.length > 100000) session.error = 'tooLong'
          else { session.text = text; session.focus = true }
          const files = (message.files ?? []).filter(file => !session.attachments.some(a => a.type === 'file' && fileName(a) === fileName(file)))
          session.attachments = [...session.attachments, ...files]
          if (session.attachments.length > 16) session.error = 'limit'
          session.mention(message.files ?? [])
          break
        }
        case 'editor': session.open = message.file; break
        case 'draft': {
          // Text that is being sent stays in front, because an accepted message removes it from there.
          const parts = session.pending ? [session.text, message.text] : [message.text, session.text]
          session.text = parts.filter(Boolean).join('\n')
          const { attachments = [] } = message
          if (message.remind) session.remind = true
          // Keep everything, also above the limits. The user decides what to remove.
          session.attachments = session.pending ? [...session.attachments, ...attachments] : [...attachments, ...session.attachments]
          if (!message.text) session.mention(attachments)
          session.error = session.text.length > 100000 ? 'tooLong' : session.attachments.length > 16 ? 'limit' : ''
          break
        }
        case 'submitted':
          if (message.accepted && session.pending) {
            // Keep Alt+K selections received while the host was resolving files.
            session.handoff = ''
            session.text = session.text.slice(session.pending.length).replace(/^[\n ]/, '')
            session.attachments = session.attachments.slice(session.pending.attachments)
            session.remind = false
            session.error = ''
            session.page()
          }
          if (message.unknownCommand) session.error = 'unknownCommand'
          session.pending = undefined
          break
      }
    }
  }
}

export function trigger(text: string, cursor: number) {
  const prefix = text.slice(0, cursor)
  const query = cursor === text.length ? commandQuery(text) : undefined
  if (query !== undefined) return { start: 0, end: cursor, kind: '/', query }
  const match = /(?:^|\s)(@[^\s@]{0,256})$/.exec(prefix)
  if (match) return { start: cursor - match[1].length, end: cursor, kind: match[1][0], query: match[1].slice(1) }
}

export function fileName({ path, range }: FileAttachment) {
  return range ? path + ':' + range.start + (range.start === range.end ? '' : '–' + range.end) : path
}

export function imageBytes(attachments: Attachment[]) {
  return attachments.reduce((sum, item) => item.type !== 'image' ? sum :
    sum + item.data.length / 4 * 3 - (item.data.endsWith('==') ? 2 : item.data.endsWith('=') ? 1 : 0), 0)
}
