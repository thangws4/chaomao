import { validAnswers, validTask, type Answer, type Proposal, type Task, type TaskSettings, index, item, key, setting, validPreview } from './validation'
import { validateUi, type UiMessage, type UiReply } from './ui/protocol'
export type { UiMessage } from './ui/protocol'
import type { ProviderId, UsageWindow } from '../core/types'
import type { ChatItem } from './model'
import type { chatStrings } from './strings'

export type Status = 'starting' | 'idle' | 'running' | 'permission' | 'stopping' | 'failed'
export type Choice = { id: string; name: string }
export type Catalog = { models: Choice[]; efforts: Choice[] }
export interface TabUsage { plan?: string; windows?: UsageWindow[] }
export interface Header {
  account: string
  provider: ProviderId
  model?: string
  modelOption?: string
  models?: Choice[]
  effort?: { id: string; current: string; choices: Choice[] }
  mode?: string
  modes?: Choice[]
  context?: { used: number; size: number }
  commands?: { name: string; description: string }[]
  image?: boolean
  /** The version of the CLI. */
  version?: string
  /** The next message that the agent expects from the user. */
  suggestion?: string
  /** The running turn accepts another message. */
  steer?: boolean
  background?: { id: string; name: string; startedAt: number }[]
  /** The CLI lost its service during the turn and connects again. */
  reconnecting?: boolean
}
export interface AgentNode {
  id: string
  parent?: string
  kind: 'command' | 'agent'
  /** A task that the user started in its own session. */
  job?: boolean
  inTurn?: boolean
  waiting?: boolean
  provider?: ProviderId
  name: string
  type?: string
  model?: string
  effort?: string
  account?: string
  state: 'running' | 'completed' | 'failed' | 'stopped'
  startedAt?: number
  endedAt?: number
  tokens?: number
  activity?: string
}
export interface AgentDetail {
  command?: string
  prompt?: string
  output?: string
  steps: { kind: 'command' | 'tool' | 'message'; text: string; failed?: boolean }[]
}
export interface AccountChoice {
  id: string; provider: ProviderId; name: string; issue?: 'quota' | 'auth' | 'failed'; current: boolean
  /** Percent left in the fullest window, and when a full account is usable again. */
  left?: number; freeAt?: number
}
export type JobStatus = Status | 'completed' | 'cancelled' | 'interrupted' | 'quota'
export interface JobView {
  id: string; title: string; status: JobStatus; branch: Tab
}
/** Messages that can wait in one conversation. */
export const queueLimit = 20
export interface Tab {
  route?: string
  segments?: { id: string; label: string; lazy?: boolean }[]
  accounts?: AccountChoice[]
  proposals?: (Proposal & { id: string })[]
  /** The known models of each provider, sent only while proposals wait. */
  catalogs?: Partial<Record<ProviderId, Catalog>>
  jobs?: JobView[]
  proposalTool?: boolean
  worker?: boolean
  /** Results of tasks go back to the main agent. */
  report?: boolean
  /** The fullest usage window of the current account, when it is nearly used up. */
  near?: { minutes?: number; used: number; resetsAt?: number }
  /** The limit stopped the last turn. It can continue at this time. */
  limitEnds?: number
  /** The time when the chat continues on its own. */
  continueAt?: number
  switching?: boolean
  archived?: boolean
  issue?: AccountChoice['issue']
  warning?: string
  id: string; label: string; status: Status; readOnly: boolean; canResume: boolean; queued: boolean
  /** The start of the first message. */
  title?: string
  /** The start of each queued message, in the order of sending. */
  queue?: { id: string; text: string }[]
  header: Header
}
/** `key` stands for a file outside the project that the user picked. The webview knows only its name. */
export type FileAttachment = { type: 'file'; path: string; key?: string; range?: { start: number; end: number }
  /** The user has this file open in the editor, and did not attach it. */
  open?: true }
export type Attachment = FileAttachment | { type: 'image'; mimeType: 'image/png' | 'image/jpeg' | 'image/webp'; data: string }
export type HistoryEntry = { id: string; title: string; updatedAt?: string; open?: boolean; archived?: boolean; unread?: boolean; group?: string }
export type Patch = { tab: string; items: ChatItem[] }
export type Strings = ReturnType<typeof chatStrings>
export type HostMessage =
  | { type: 'snapshot'; tabs: Tab[]; active: string; patches: Patch[]; strings: Strings }
  | { type: 'patch'; tabs: Tab[]; active: string; patches: Patch[] }
  | { type: 'diagram:asset'; request: string; data: string }
  | UiReply

export type ClientMessage =
  | { type: 'focus'; focused: boolean }
  | { type: 'diagram:load'; request: string }
  | { type: 'ready' | 'new' }
  | { type: 'compose'; tab: string; text: string; remind: boolean; attachments?: Attachment[] }
  | { type: 'switch'; tab: string; account: string }
  | { type: 'back'; tab: string }
  | { type: 'openSegment'; tab: string }
  | { type: 'openJob'; tab: string }
  | { type: 'createTask'; tab: string }
  | { type: 'rejectTask'; tab: string; id: string }
  | { type: 'runTask'; tab: string; id: string; account: string; value: Task; access: 'read' | 'write' } & TaskSettings
  | { type: 'newSession'; tab: string }
  /** Continues in a new session from before a message of the user. */
  | { type: 'fork'; tab: string; id: string }
  /** Restores the files to before a message of the user. */
  | { type: 'rewind'; tab: string; id: string; fork: boolean }
  /** Opens the CLI again with the same conversation. */
  | { type: 'restart'; tab: string }
  /** Lets the user pick files from the computer. */
  | { type: 'attach'; tab: string }
  /** Gives Claude the tools of Claude in Chrome. */
  | { type: 'browse'; tab: string }
  /** Opens a terminal to choose one of the user's Claude sessions in the cloud. */
  | { type: 'cloud'; tab: string }
  /** Moves the draft to an editor tab, which has more room and can take dictation. */
  | { type: 'write'; tab: string; text: string; dictate: boolean }
  /** Opens the change of a request in the editor, where the user can edit it. */
  | { type: 'review'; tab: string; id: string }
  | { type: 'select'; tab: string }
  | { type: 'close'; tab: string }
  | { type: 'cancel'; tab: string }
  | { type: 'resume'; tab: string }
  | { type: 'login'; tab: string }
  | { type: 'prompt'; tab: string; handoff?: string; text: string; attachments?: Attachment[] }
  | { type: 'enqueue'; tab: string; text: string; attachments?: Attachment[] }
  /** Sends into the running turn. */
  | { type: 'interject'; tab: string; text: string; attachments?: Attachment[] }
  | { type: 'unqueue'; tab: string; id: string; now: boolean }
  /** Without answers, the user skips the question. */
  | { type: 'answer'; tab: string; id: string; answers?: Answer[] }
  | { type: 'report'; tab: string; on: boolean }
  | { type: 'continue'; tab: string; on: boolean }
  /** Stops a turn that gets no answer, and asks the agent to go on. */
  | { type: 'nudge'; tab: string }
  | { type: 'permission'; tab: string; id: string; option: number }
  | { type: 'setMode'; tab: string; mode: string }
  | { type: 'setOption'; tab: string; id: string; value: string }
  | UiMessage

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}
const identifier = (s: unknown) => typeof s === 'string' && !!s.trim() && s.length <= 256 && !/\p{Cc}/u.test(s)

const imageLimit = 5 * 1024 * 1024
function attachments(values: unknown) {
  if (!Array.isArray(values) || !values.length || values.length > 16) return false
  let bytes = 0
  for (const a of values) {
    if (!object(a)) return false
    if ('open' in a && (a.open !== true || a.type !== 'file' || 'key' in a)) return false
    const count = Object.keys(a).length - Number('open' in a)
    if (a.type === 'file') {
      if (typeof a.path !== 'string' || a.path.length > 4096 || /[:\\\p{Cc}]/u.test(a.path) ||
          a.path.split('/').some(part => !part || part === '.' || part === '..')) return false
      if ('range' in a) {
        const r = a.range
        if (count !== 3 || !object(r) || Object.keys(r).length !== 2 || !index(r.start) ||
            !index(r.end) || r.start < 1 || r.start > r.end) return false
      } else if ('key' in a ? count !== 3 || !key(a.key) : count !== 2) return false
    } else if (a.type === 'image') {
      if (count !== 3 || typeof a.mimeType !== 'string' || !['image/png', 'image/jpeg', 'image/webp'].includes(a.mimeType) ||
          typeof a.data !== 'string' || !a.data || a.data.length % 4 ||
          a.data.length > Math.ceil(imageLimit / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(a.data)) return false
      bytes += a.data.length / 4 * 3 - (a.data.endsWith('==') ? 2 : a.data.endsWith('=') ? 1 : 0)
      if (bytes > imageLimit) return false
    } else return false
  }
  return true
}

export function validate(m: unknown): m is ClientMessage {
  if (!object(m)) return false
  const count = Object.keys(m).length
  if (m.type === 'focus') return count === 2 && typeof m.focused === 'boolean'
  if (m.type === 'diagram:load') return count === 2 && Object.hasOwn(m, 'type') &&
    Object.hasOwn(m, 'request') && key(m.request)
  if (m.type === 'ready' || m.type === 'new') return count === 1
  if (!key(m.tab)) return false
  switch (m.type) {
    case 'compose': return count === 4 + Number('attachments' in m) && typeof m.text === 'string' &&
      m.text.length <= 100000 && typeof m.remind === 'boolean' &&
      (!('attachments' in m) || (Array.isArray(m.attachments) && !m.attachments.length) || attachments(m.attachments))
    case 'switch': return count === 3 && key(m.account)
    case 'back': case 'openSegment': case 'openJob': case 'createTask': return count === 2
    case 'rejectTask': return count === 3 && key(m.id)
    case 'runTask': return count === 6 + Number('model' in m) + Number('effort' in m) && key(m.id) && key(m.account) && validTask(m.value) &&
      (m.access === 'read' || m.access === 'write') && (!('model' in m) || setting(m.model)) && (!('effort' in m) || setting(m.effort))
    case 'newSession': case 'restart': case 'attach': case 'browse': case 'cloud': case 'close': case 'select': case 'cancel': case 'nudge': case 'resume': case 'login': return count === 2
    case 'fork': return count === 3 && item(m.id)
    case 'write': return count === 4 && typeof m.text === 'string' && m.text.length <= 100000 && typeof m.dictate === 'boolean'
    case 'review': return count === 3 && item(m.id)
    case 'rewind': return count === 4 && item(m.id) && typeof m.fork === 'boolean'
    case 'setMode': return count === 3 && identifier(m.mode)
    case 'setOption': return count === 4 && identifier(m.id) && identifier(m.value)
    case 'unqueue': return count === 4 && key(m.id) && typeof m.now === 'boolean'
    case 'report': case 'continue': return count === 3 && typeof m.on === 'boolean'
    case 'answer': return item(m.id) && (count === 3 || (count === 4 && validAnswers(m.answers)))
    case 'prompt': case 'enqueue': case 'interject': {
      const extra = 'handoff' in m ? 1 : 0
      if (extra && (m.type !== 'prompt' || typeof m.handoff !== 'string' || !m.handoff.trim() || m.handoff.length > 16000)) return false
      return typeof m.text === 'string' && m.text.length <= 100000 &&
        ('attachments' in m ? count === 4 + extra && attachments(m.attachments) : count === 3 + extra && !!m.text.trim())
    }
    case 'permission': return count === 4 && item(m.id) && index(m.option)
    default: return validateUi(m, count)
  }
}

export function applyPatch(previous: ChatItem[], patch: Patch) {
  const items = previous.slice()
  for (const item of patch.items) {
    if (item.kind === 'tool' && item.diffs?.some(d => d.preview !== undefined && !validPreview(d.preview))) {
      items[Number(item.id)] = { ...item, diffs: item.diffs.map(d =>
        validPreview(d.preview) ? d : { ...d, preview: undefined }) }
    } else items[Number(item.id)] = item
  }
  return items
}
