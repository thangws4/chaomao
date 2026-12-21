import { index, item, key, validPreview } from './validation'
import { validateUi, type UiMessage, type UiReply } from './ui/protocol'
export type { UiMessage } from './ui/protocol'
import type { ProviderId, UsageWindow } from '../core/types'
import type { ChatItem } from './model'
import type { chatStrings } from './strings'

export type Status = 'starting' | 'idle' | 'running' | 'permission' | 'stopping' | 'failed'
export type Choice = { id: string; name: string }
export interface TabUsage { plan?: string; windows?: UsageWindow[] }
export interface Header extends TabUsage {
  account: string
  provider: ProviderId
  model?: string
  modelOption?: string
  models?: Choice[]
  mode?: string
  modes?: Choice[]
  context?: { used: number; size: number }
  commands?: { name: string; description: string }[]
  image?: boolean
}
export interface Tab {
  id: string; label: string; status: Status; readOnly: boolean; canResume: boolean; queued: boolean
  header: Header
}
export type FileAttachment = { type: 'file'; path: string; range?: { start: number; end: number } }
export type Attachment = FileAttachment | { type: 'image'; mimeType: 'image/png' | 'image/jpeg' | 'image/webp'; data: string }
export type HistoryEntry = { id: string; title: string; updatedAt?: string }
export type Patch = { tab: string; items: ChatItem[] }
export type Strings = ReturnType<typeof chatStrings>
export type HostMessage =
  | { type: 'snapshot'; tabs: Tab[]; active: string; patches: Patch[]; strings: Strings }
  | { type: 'patch'; tabs: Tab[]; active: string; patches: Patch[] }
  | UiReply

export type ClientMessage =
  | { type: 'focus'; focused: boolean }
  | { type: 'ready' | 'new' }
  | { type: 'select'; tab: string }
  | { type: 'close'; tab: string }
  | { type: 'cancel'; tab: string }
  | { type: 'resume'; tab: string }
  | { type: 'login'; tab: string }
  | { type: 'prompt'; tab: string; text: string; attachments?: Attachment[] }
  | { type: 'enqueue'; tab: string; text: string; attachments?: Attachment[] }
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
    const count = Object.keys(a).length
    if (a.type === 'file') {
      if (typeof a.path !== 'string' || a.path.length > 4096 || /[:\\\p{Cc}]/u.test(a.path) ||
          a.path.split('/').some(part => !part || part === '.' || part === '..')) return false
      if ('range' in a) {
        const r = a.range
        if (count !== 3 || !object(r) || Object.keys(r).length !== 2 || !index(r.start) ||
            !index(r.end) || r.start < 1 || r.start > r.end) return false
      } else if (count !== 2) return false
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
  if (m.type === 'ready' || m.type === 'new') return count === 1
  if (!key(m.tab)) return false
  switch (m.type) {
    case 'close': case 'select': case 'cancel': case 'resume': case 'login': return count === 2
    case 'setMode': return count === 3 && identifier(m.mode)
    case 'setOption': return count === 4 && identifier(m.id) && identifier(m.value)
    case 'prompt': case 'enqueue': return typeof m.text === 'string' && m.text.length <= 100000 &&
      ('attachments' in m ? count === 4 && attachments(m.attachments) : count === 3 && !!m.text.trim())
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
