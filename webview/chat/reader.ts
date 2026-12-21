import type { ChatItem } from '../../src/chat/model'
import type { Status } from '../../src/chat/protocol'

export type Item<K extends ChatItem['kind']> = Extract<ChatItem, { kind: K }>
export type Step = Item<'tool' | 'thinking'>
export const busy = (status: Status) => status === 'running' || status === 'permission' || status === 'stopping'
export const activeStep = (s: Step) => s.kind === 'thinking' ? s.streaming : s.status === 'pending' || s.status === 'in_progress'

type Watch = { start: number; end?: number; sent: number; finished?: number }
export class Clocks {
  readonly times = new Map<string, Watch>()
  private open = new Set<string>()
  private user?: string

  observe(items: ChatItem[], changes: ChatItem[], running: boolean, snapshot: boolean, now = performance.now()) {
    const latest = lastItem(items, i => i.kind === 'user')?.id
    const stop = (id: string) => {
      const watch = this.times.get(id)!
      watch.end = now
      watch.finished = Date.now()
      this.open.delete(id)
    }
    if (snapshot) {
      for (const id of this.open) this.times.delete(id)
      this.open.clear()
    } else if (!running || latest !== this.user) {
      for (const id of this.open) stop(id)
    }
    this.user = latest
    if (!running || snapshot || !latest) return
    for (const item of changes) {
      if (Number(item.id) < Number(latest)) continue
      if (item.kind !== 'user' && item.kind !== 'thinking' && item.kind !== 'tool') continue
      if (item.kind !== 'user' && !activeStep(item)) {
        if (this.open.has(item.id)) stop(item.id)
      } else if (!this.times.has(item.id)) {
        this.times.set(item.id, { start: now, sent: Date.now() })
        this.open.add(item.id)
      }
    }
  }

  elapsed(steps: ChatItem[], now = performance.now()) {
    const first = this.times.get(steps[0]?.id)
    if (!first || !this.times.has(steps.at(-1)!.id)) return 0
    let end = first.start
    for (const step of steps) {
      const time = this.times.get(step.id)
      if (time) end = Math.max(end, time.end ?? now)
    }
    return Math.floor((end - first.start) / 1000)
  }
}

export const pageSize = 300
export type Row = {
  item: ChatItem; steps?: Step[]; running: boolean; active: boolean
  reply?: { user?: ChatItem; parts: string[] }
}
export function rows(items: ChatItem[], start: number, end: number, running: boolean) {
  const result: Row[] = []
  let turn = 0
  while (turn < items.length) {
    let next = turn + 1
    while (next < items.length && items[next].kind !== 'user') next++
    if (turn >= end) break
    if (next <= start) { turn = next; continue }
    const live = running && next === items.length
    let lastAssistant = next - 1
    while (lastAssistant >= turn && items[lastAssistant].kind !== 'assistant') lastAssistant--
    let thoughtEnd = turn
    for (let i = turn; i < next;) {
      const item = items[i]
      let j = i + 1
      let steps: Step[] | undefined
      if (i >= thoughtEnd && (item.kind === 'tool' || item.kind === 'thinking')) {
        while (j < next && (items[j].kind === 'tool' || items[j].kind === 'thinking')) j++
        const group = items.slice(i, j) as Step[]
        if (group.some(s => s.kind === 'tool')) steps = group
        else { thoughtEnd = j; j = i + 1 }
      }
      if (j > start && i < end && !(item.kind === 'permission' && item.resolved === undefined)) {
        const row: Row = { item, steps, running: live,
          active: live && !!steps && (steps.some(activeStep) || lastAssistant < j) }
        if (j === next && !live) {
          const parts = items.slice(turn, next).flatMap(m => m.kind === 'assistant' ? [m.markdown] : [])
          if (parts.some(Boolean)) row.reply = { parts, user: items[turn].kind === 'user' ? items[turn] : undefined }
        }
        result.push(row)
      }
      i = j
    }
    turn = next
  }
  return result
}

export function lastItem(items: ChatItem[], match: (item: ChatItem) => boolean) {
  for (let i = items.length - 1; i >= 0; i--) if (match(items[i])) return items[i]
}
