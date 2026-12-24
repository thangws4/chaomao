import type { AgentDetail, AgentNode, Attachment, FileAttachment, HistoryEntry, Strings } from '../protocol'
import { index, item, key } from '../validation'

export type Place = 'editor' | 'window' | 'side'
export type UiReply =
  | { type: 'submitted'; tab: string; accepted: boolean; unknownCommand?: boolean }
  | { type: 'files'; tab: string; query: string; files: FileAttachment[] }
  | { type: 'history'; tab: string; entries: HistoryEntry[] }
  | { type: 'map'; tab: string; nodes: AgentNode[] }
  | { type: 'task'; tab: string; id: string; detail: AgentDetail }
  | { type: 'steer'; tab: string; id: string; accepted: boolean }
  | { type: 'plugins'; tab: string; view: PluginsView }
  | { type: 'comments'; tab: string; id: string; comments: PlanComment[] }
  /** The content of the plan tab. */
  | { type: 'plan'; tab: string; id: string; text: string; open: boolean; comments: PlanComment[]; strings: Strings }
  | { type: 'reveal'; tab: string; part: string }
  | { type: 'selection'; tab: string; text: string; files?: FileAttachment[] }
  /** The file that the editor shows. It goes with the next message, unless the user takes it out. */
  | { type: 'editor'; tab: string; file?: FileAttachment }
  /** A queued message that was not sent, or a message to send again. `remind` asks to attach its files again. */
  | { type: 'draft'; tab: string; text: string; attachments?: Attachment[]; remind?: boolean }
  | { type: 'settings'; enterToSend: boolean; where: Place }
  /** The names from a `paths` request that are files. */
  | { type: 'paths'; tab: string; found: string[] }
  | { type: 'image'; tab: string; request: string; src?: string }

export type ImageRequest =
  | { type: 'image'; tab: string; request: string; id: string; index?: number }
  | { type: 'image'; tab: string; request: string; path: string }

export type AgentMessage =
  | { type: 'map'; tab: string }
  | { type: 'task'; tab: string; id: string }
  /** Asks the main agent to stop an agent, or to change what it does. */
  | { type: 'steer'; tab: string; id: string; change?: string }

export const maxComments = 50
export interface PlanComment { id: string; quote: string; text: string }

export interface PluginItem {
  id: string; name: string; enabled: boolean
  description?: string; version?: string
  /** Claude installs a plugin for the user, a project, or the user in one project. */
  scope?: string
  builtin?: boolean; locked?: boolean; elsewhere?: boolean
  removable?: boolean; updatable?: boolean; configurable?: boolean
  errors?: string[]
}
export interface AvailablePlugin { id: string; name: string; description?: string; marketplace: string; installs?: number }
export interface Marketplace { name: string; source: string; removable: boolean; refreshable: boolean }
export interface PluginNote { text: string; failed?: boolean; /** The session needs no restart. */ unchanged?: boolean }
export interface PluginsView {
  query: string
  /** Missing lists are still loading. */
  installed?: PluginItem[]; marketplaces?: Marketplace[]
  available?: { items: AvailablePlugin[]; total: number }
  error?: string
  /** IDs of plugins that a command changes now. Marketplaces have the prefix `market:`. */
  busy: string[]
  notes: Record<string, PluginNote>
  browse: boolean; scopes: boolean; shared: boolean
  /** Something changed after this session opened. */
  restart: boolean
}
export const pluginActions = ['install', 'uninstall', 'enable', 'disable', 'update', 'configure'] as const
export type PluginMessage =
  | { type: 'plugins'; tab: string; query: string; reload: boolean }
  | { type: 'plugin'; tab: string; action: typeof pluginActions[number]; id: string; scope?: string; keep?: boolean }
  | { type: 'marketplace'; tab: string; action: 'add' | 'remove' | 'update'; name: string }

export type UiMessage =
  | PluginMessage
  | { type: 'link'; tab: string; value: string }
  /** Asks which names in a response are files, so that only those become links. */
  | { type: 'paths'; tab: string; paths: string[] }
  | { type: 'openDiff'; tab: string; id: string; index: number }
  | { type: 'openPlan' | 'openOutput'; tab: string; id: string }
  /** Opens a file outside the project that the user attached. */
  | { type: 'openAttachment'; tab: string; key: string }
  /** Shows a picture of the page in an editor tab. */
  | { type: 'openImage'; tab: string; src: string; label: string }
  | { type: 'bookmark'; tab: string; id: string; on: boolean }
  /** Gives the chat the whole window, or takes it back. */
  | { type: 'expand'; tab: string }
  | { type: 'place'; tab: string; where: Place }
  | { type: 'comment'; tab: string; id: string; quote: string; text: string }
  | { type: 'uncomment'; tab: string; id: string; comment: string }
  /** Declines a request. The agent gets the text and the comments on its plan. */
  | { type: 'redirect'; tab: string; id: string; text: string }
  | { type: 'insert'; tab: string; text: string }
  | { type: 'copy'; tab: string; text: string }
  | { type: 'files'; tab: string; query: string }
  | { type: 'history'; tab: string }
  | { type: 'load'; tab: string; id: string }
  | { type: 'manage'; tab: string; id: string }
  | AgentMessage
  | ImageRequest

const agent = (id: unknown) => typeof id === 'string' && /^[\w-]{1,64}$/.test(id)
/** Text for a command line. It can never look like an option. */
const argument = (s: unknown) => typeof s === 'string' && !!s.trim() && !s.trim().startsWith('-') && s.length <= 1024 && !/\p{Cc}/u.test(s)

// The shared validator has already checked the tab key.
export function validateUi(m: Record<string, unknown>, count: number) {
  switch (m.type) {
    case 'history': case 'map': return count === 2
    case 'load': case 'manage': return count === 3 && key(m.id)
    case 'task': return count === 3 && agent(m.id)
    case 'plugins': return count === 4 && typeof m.query === 'string' && m.query.length <= 256 && typeof m.reload === 'boolean'
    case 'plugin': return count === 4 + Number('scope' in m) + Number('keep' in m) && argument(m.id) &&
      pluginActions.some(action => action === m.action) && (!('scope' in m) || ['user', 'project', 'local', 'managed', 'session'].includes(String(m.scope))) &&
      (!('keep' in m) || typeof m.keep === 'boolean')
    case 'marketplace': return count === 4 && argument(m.name) && ['add', 'remove', 'update'].includes(String(m.action))
    case 'steer': return agent(m.id) && (count === 3 || (count === 4 && typeof m.change === 'string' &&
      !!m.change.trim() && m.change.length <= 8000))
    case 'copy': case 'insert': return count === 3 && typeof m.text === 'string' && !!m.text && m.text.length <= 100000
    case 'files': return count === 3 && typeof m.query === 'string' && m.query.length <= 256 && !/\p{Cc}/u.test(m.query)
    case 'link': return count === 3 && typeof m.value === 'string' && m.value.length <= 4096
    case 'paths': return count === 3 && Array.isArray(m.paths) && m.paths.length > 0 && m.paths.length <= 100 &&
      m.paths.every(p => typeof p === 'string' && !!p && p.length <= 512 && !/[\p{Cc}"]/u.test(p))
    case 'openDiff': return count === 4 && item(m.id) && index(m.index)
    case 'openPlan': case 'openOutput': return count === 3 && item(m.id)
    case 'openAttachment': return count === 3 && key(m.key)
    case 'openImage': return count === 4 && typeof m.label === 'string' && m.label.length <= 4096 && typeof m.src === 'string' &&
      m.src.length <= 7_100_000 && /^data:image\/(?:(?:png|jpeg|webp|gif);base64|svg\+xml;charset=utf-8),/.test(m.src)
    case 'bookmark': return count === 4 && item(m.id) && typeof m.on === 'boolean'
    case 'expand': return count === 2
    case 'place': return count === 3 && (m.where === 'side' || m.where === 'editor' || m.where === 'window')
    case 'comment': return count === 5 && item(m.id) && typeof m.quote === 'string' && !!m.quote.trim() && m.quote.length <= 4000 &&
      typeof m.text === 'string' && !!m.text.trim() && m.text.length <= 4000
    case 'uncomment': return count === 4 && item(m.id) && key(m.comment)
    case 'redirect': return count === 4 && item(m.id) && typeof m.text === 'string' && m.text.length <= 8000
    case 'image': {
      if (!Object.hasOwn(m, 'type') || !Object.hasOwn(m, 'tab') || !Object.hasOwn(m, 'request') || !key(m.request)) return false
      if (Object.hasOwn(m, 'path')) {
        return count === 4 && typeof m.path === 'string' && m.path.length > 0 &&
          m.path.length <= 4096 && !/\p{Cc}/u.test(m.path)
      }
      return Object.hasOwn(m, 'id') && item(m.id) &&
        (Object.hasOwn(m, 'index') ? count === 5 && index(m.index) : count === 4)
    }
    default: return false
  }
}
