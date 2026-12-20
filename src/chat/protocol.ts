import type { ChatItem } from './model'
import type { chatStrings } from './strings'

export type Status = 'starting' | 'idle' | 'running' | 'permission' | 'stopping' | 'failed'
export interface Tab { id: string; label: string; status: Status; readOnly: boolean; canResume: boolean; queued: boolean }
export type Patch = { tab: string; items: ChatItem[] }
export type Strings = ReturnType<typeof chatStrings>
export type HostMessage =
  | { type: 'snapshot'; tabs: Tab[]; active: string; patches: Patch[]; strings: Strings }
  | { type: 'patch'; tabs: Tab[]; active: string; patches: Patch[] }
export type ClientMessage =
  | { type: 'ready' | 'new' }
  | { type: 'select' | 'close' | 'cancel' | 'resume' | 'login'; tab: string }
  | { type: 'prompt' | 'enqueue'; tab: string; text: string }
  | { type: 'permission'; tab: string; id: string; option: number }
  | { type: 'link'; tab: string; value: string }

export function validate(value: unknown): value is ClientMessage {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const m = value as Record<string, unknown>
  const count = Object.keys(m).length
  if (m.type === 'ready' || m.type === 'new') return count === 1
  if (typeof m.tab !== 'string' || !/^[a-f0-9-]{36}$/.test(m.tab)) return false
  switch (m.type) {
    case 'close': case 'select': case 'cancel': case 'resume': case 'login': return count === 2
    case 'prompt': case 'enqueue': return count === 3 && typeof m.text === 'string' && m.text.length <= 100000 && !!m.text.trim()
    case 'link': return count === 3 && typeof m.value === 'string' && m.value.length <= 4096
    case 'permission': return count === 4 && typeof m.id === 'string' && /^\d{1,9}$/.test(m.id) &&
      typeof m.option === 'number' && Number.isSafeInteger(m.option) && m.option >= 0
    default: return false
  }
}

export function applyPatch(previous: ChatItem[], patch: Patch) {
  const items = previous.slice()
  for (const item of patch.items) items[Number(item.id)] = item
  return items
}
