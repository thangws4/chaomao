import type { ChatItem } from '../../src/chat/model'
import type { Choice, HistoryEntry, Status } from '../../src/chat/protocol'

export type Item<K extends ChatItem['kind']> = Extract<ChatItem, { kind: K }>
export type Step = Item<'tool' | 'thinking'>
export const busy = (status: Status) => status === 'running' || status === 'permission' || status === 'stopping'
export const activeStep = (s: Step) => s.kind === 'thinking' ? s.streaming : s.status === 'pending' || s.status === 'in_progress'

const working = (item: Item<'subagent'>) => ['pending', 'running', 'requires_action'].includes(item.state)

// Agents often start a thought with a Markdown heading. Its first line is enough for a closed row.
export const thoughtSummary = (text: string) =>
  text.trimStart().slice(0, 200).split('\n', 1)[0].replace(/^#+ |[*`]/g, '').trim()

/** What waits for the user, oldest first. */
export const openRequests = (items: ChatItem[]) => items.filter((i): i is Item<'permission' | 'question'> =>
  (i.kind === 'permission' && i.resolved === undefined) || (i.kind === 'question' && !i.state))

/** Moves the focus to a new card, unless the user is typing a message. */
export function takeFocus(node: HTMLElement) {
  document.querySelectorAll<HTMLDialogElement>('dialog[open]').forEach(dialog => dialog.close())
  const { activeElement } = document
  if (!(activeElement instanceof HTMLTextAreaElement && activeElement.value)) node.focus({ preventScroll: true })
  node.scrollIntoView({ block: 'nearest' })
}

type Watch = { start: number; end?: number; sent: number; finished?: number }
export class Clocks {
  readonly times = new Map<string, Watch>()
  private open = new Set<string>()
  private user?: string
  private running = false
  private started?: number
  private changed = 0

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
    // A snapshot does not say when the turn started.
    if (!running || snapshot) this.started = undefined
    else if (!this.running || latest !== this.user) this.started = now
    if (snapshot || changes.length || running !== this.running) this.changed = now
    this.running = running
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

  turn(now = performance.now()) {
    return this.started === undefined ? 0 : Math.floor((now - this.started) / 1000)
  }

  // The agent owes output, but nothing came for 20 seconds. A running step is not silence.
  silent(items: ChatItem[], now = performance.now()) {
    if (!this.running || now - this.changed < 20_000) return false
    for (let i = items.length - 1; i >= 0; i--) {
      const item = items[i]
      if (item.kind === 'user') break
      if ((item.kind === 'tool' || item.kind === 'thinking') && activeStep(item)) return false
      if (item.kind === 'assistant' && item.streaming) return false
      if (item.kind === 'subagent' && working(item)) return false
    }
    return true
  }

  /** Nothing came for two minutes. A thought that has stopped growing counts too, but a command or a subagent can take its time. */
  stalled(items: ChatItem[], now = performance.now()) {
    if (!this.running || now - this.changed < 120_000) return false
    for (let i = items.length - 1; i >= 0 && items[i].kind !== 'user'; i--) {
      const item = items[i]
      if (item.kind === 'tool' && activeStep(item) || item.kind === 'subagent' && working(item)) return false
    }
    return true
  }

  /** The CLI reported something that is not in the list. */
  heard(now = performance.now()) { this.changed = now }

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

export const choiceName = (choices?: Choice[], id?: string) => choices?.find(choice => choice.id === id)?.name ?? id

/** claude-opus-5-6 → Opus 5.6, gpt-6.2-sol → GPT-6.2 Sol. Other names stay as they are. */
export function modelName(id: string) {
  const claude = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{6,})?(\[\w+\])?$/.exec(id)
  const title = (word: string) => word[0].toUpperCase() + word.slice(1)
  if (claude) return title(claude[1]) + ' ' + claude[2] + (claude[3] ? '.' + claude[3] : '') + (claude[4] ? ' ' + claude[4] : '')
  const gpt = /^gpt-([\d.]+)((?:-[a-z]+)*)$/.exec(id)
  return gpt ? 'GPT-' + gpt[1] + gpt[2].split('-').filter(Boolean).map(word => ' ' + title(word)).join('') : id
}

export function tokenCount(tokens: number) {
  return tokens < 1000 ? String(tokens) : tokens < 999_500 ? Math.round(tokens / 1000) + 'K' : (tokens / 1e6).toFixed(1) + 'M'
}

export function sessionGroups(entries: HistoryEntry[], query: string, now: Date, archived = false) {
  const groups = { today: [], yesterday: [], week: [], older: [], undated: [] } as
    Record<'today' | 'yesterday' | 'week' | 'older' | 'undated', { entry: HistoryEntry; date?: Date }[]>
  const named = new Map<string, typeof groups.today>()
  const midnight = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
  const needle = query.trim().toLowerCase()
  for (const entry of entries) {
    if (entry.archived && !archived && !needle) continue
    if (!entry.title.toLowerCase().includes(needle) && !entry.group?.toLowerCase().includes(needle)) continue
    const date = entry.updatedAt ? new Date(entry.updatedAt) : undefined
    if (entry.group) {
      const items = named.get(entry.group) ?? []
      items.push({ entry, date })
      named.set(entry.group, items)
      continue
    }
    // Round, because a day has 23 or 25 hours when the clock changes.
    const days = date && Math.round((midnight(now) - midnight(date)) / 864e5)
    groups[days === undefined ? 'undated' : days < 1 ? 'today' : days < 2 ? 'yesterday' : days < 7 ? 'week' : 'older'].push({ entry, date })
  }
  const dates = (Object.keys(groups) as (keyof typeof groups)[]).filter(name => groups[name].length)
  const sections = [
    ...[...named.keys()].sort().map(name => ({ name, when: undefined, items: named.get(name)! })),
    ...dates.map(name => ({ name, when: name, items: groups[name] }))
  ]
  for (const { items } of sections) items.sort((a, b) => (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0))
  return sections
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
    while (next < items.length) {
      const item = items[next]
      if (item.kind === 'user' || (item.kind === 'notice' && item.boundary)) break
      next++
    }
    if (turn >= end) break
    if (next <= start) { turn = next; continue }
    const live = running && next === items.length
    let lastAssistant = next - 1
    while (lastAssistant >= turn && items[lastAssistant].kind !== 'assistant' && items[lastAssistant].kind !== 'image') lastAssistant--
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
      if (j > start && i < end && !openRequests([item]).length) {
        const row: Row = { item, steps, running: live,
          active: live && !!steps && (steps.some(activeStep) || lastAssistant < j) }
        if (i === lastAssistant && !live) {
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
