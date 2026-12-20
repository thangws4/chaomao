import type { ProviderId, UsageStatus, UsageWindow } from '../core/types'
import type { SidebarStrings } from '../ui/protocol'

export interface Preferences {
  fontFamily: string
  fontSize: number
  minimumContrastRatio: number
  lineHeight: number
  cursorStyle: 'block' | 'bar' | 'underline'
  cursorBlink: boolean
  scrollback: number
  accessibility: 'on' | 'off' | 'auto'
  keys: string[]
}
export type Renderer = 'auto' | 'webgl' | 'dom'
export interface Dimensions { cols: number, rows: number }
export interface Channel { tab: string, epoch: string }
export interface TabView {
  tab: string
  reference: string
  provider: ProviderId
  label: string
  cwd: string
  shortCwd: string
  started?: number
  version?: string
  status: 'running' | 'exited' | 'error'
  code?: number
  live: boolean
}
export interface Header {
  email?: string
  plan?: string
  status?: UsageStatus
  windows: UsageWindow[]
}
export type Strings = SidebarStrings & Record<'close' | 'change' | 'restart' | 'native' | 'stop' | 'collapse' |
  'openLink' | 'expand' | 'running' | 'exited' | 'error' | 'tabs' | 'shell' | 'copy' | 'paste' | 'clear' | 'selectAll' | 'search' | 'next' | 'previous' |
  'dismiss' | 'notFound' | 'menu', string>
export interface Model {
  tabs: TabView[]
  active?: string
  header?: Header
  collapsed: boolean
}
export type Frame = { type: 'start', renderer: Renderer, scrollback: number, snapshot: ArrayBuffer, readOnly?: boolean } & Dimensions & Channel
export type HostMessage = Frame
  | ({ type: 'output', data: ArrayBuffer, skip?: number, limit?: number } & Channel)
  | { type: 'focus' }
  | { type: 'settings', preferences: Preferences }
  | ({ type: 'paste', data: string } & Channel)
  | { type: 'init', strings: Strings, language: string }
  | ({ type: 'model' } & Model)

// Strip embedded delimiters before xterm adds its own bracketed paste markers.
export function cleanPaste(data: string) {
  return data.replace(/(?:\x1b\[|\x9b)20[01]~|[\x1b\x80-\x9f]/g, '')
}

// A resize or scrollback change can overtake an in-flight output batch.
export function safeSkip(skip: number, limit: number, rows: number, scrollback: number) {
  return rows + scrollback + 1 <= limit ? skip : 0
}

export type Action = 'select' | 'close' | 'restart' | 'native' | 'interrupt' | 'switch'
export type ClientMessage = { type: 'ready' | 'new' | 'toggle' }
  | { type: Action, tab: string }
  | ({ type: 'input' | 'link' | 'copy', data: string } & Channel)
  | ({ type: 'drop', paths: string[] } & Channel)
  | ({ type: 'paste' | 'clear' } & Channel)
  | ({ type: 'ack', units: number } & Channel)
  | ({ type: 'resize' } & Dimensions & Channel)

export function valid(message: unknown, active?: Channel, tabs?: ReadonlyMap<string, unknown>): message is ClientMessage {
  if (!message || typeof message !== 'object') return false
  const m = message as Partial<ClientMessage>
  if (m.type === 'ready' || m.type === 'new' || m.type === 'toggle') return true
  if (!('tab' in m) || typeof m.tab !== 'string') return false
  switch (m.type) {
    case 'select': case 'close': case 'restart': case 'native': case 'interrupt': case 'switch':
      return !!tabs?.has(m.tab)
  }
  if (!active || !('epoch' in m) || m.tab !== active.tab || m.epoch !== active.epoch) return false
  switch (m.type) {
    case 'clear': case 'paste': return true
    case 'drop': return Array.isArray(m.paths) && m.paths.length <= 100 &&
      m.paths.every(p => typeof p === 'string' && p.length > 0 && p.length <= 4096)
    case 'copy': return typeof m.data === 'string' && m.data.length <= 32 * 1024 * 1024
    case 'link': return typeof m.data === 'string' && m.data.length <= 8192
    case 'input': return typeof m.data === 'string' && m.data.length > 0 && m.data.length <= 65536
    case 'ack': return Number.isSafeInteger(m.units) && !!m.units && m.units > 0
    case 'resize': return Number.isInteger(m.cols) && !!m.cols && m.cols >= 2 && m.cols <= 512 &&
      Number.isInteger(m.rows) && !!m.rows && m.rows >= 1 && m.rows <= 256
    default: return false
  }
}
