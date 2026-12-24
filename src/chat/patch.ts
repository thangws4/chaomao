import { isAbsolute, relative, resolve, sep } from 'node:path'
import { inside } from '../core/safePath'
import type { UsageWindow } from '../core/types'
import type { Header, Choice, TabUsage } from './protocol'
import type { ChatItem } from './model'

import { displayText } from './preview'
import { endedTasks } from './results'
import { validPreview } from './validation'

// Filter the accumulated item, never individual deltas. Keep metadata, ACP ids,
// raw tool input and unverified file locations on the host.
// Labels and names additionally hide absolute paths outside `roots`.
export function display(text: string, roots: readonly string[] = []) {
  return displayText(text)
    .replace(/(?<![\w.:/])(?:\/(?:[^\s"'<>\x60/]+\/)+[^\s"'<>\x60/]*|(?:[a-z]:[\\/]|\\\\)[^\s"'<>\x60]+)/gi,
      path => isAbsolute(path) && roots.some(root => inside(root, path)) ? path : '[…]')
}

export function projectUsage({ plan, windows }: TabUsage): TabUsage {
  const result: TabUsage = {}
  if (plan) result.plan = display(plan)
  if (windows) result.windows = windows.map(({ key, label, usedPercent, resetsAt, remainingAmount, disabled, windowMinutes }) =>
    ({ key: display(key), label: display(label), usedPercent, resetsAt, remainingAmount, disabled, windowMinutes }))
  return result
}

const modelGroup = ({ key }: UsageWindow) => Number(/^agy:(\d+):/.exec(key)?.[1] ?? 0)
const generalWeek = ({ key, windowMinutes }: UsageWindow) => windowMinutes === 10080 && (key === 'seven_day' || key.startsWith('codex:'))

// Live updates may carry only the windows that changed.
export function mergeWindows(base: readonly UsageWindow[] = [], next: readonly UsageWindow[] = []): UsageWindow[] {
  const now = Date.now()
  const current = new Map<string, UsageWindow>()
  for (const w of [...base, ...next]) {
    if (w.resetsAt === undefined || w.resetsAt > now) current.set(w.key, w)
  }
  return [...current.values()].sort((a, b) => modelGroup(a) - modelGroup(b) ||
    (a.windowMinutes ?? Infinity) - (b.windowMinutes ?? Infinity) || Number(generalWeek(b)) - Number(generalWeek(a)))
}

export function projectHeader(h: Header): Header {
  const choice = ({ id, name }: Choice) => ({ id: display(id), name: display(name) })
  const effort = h.effort
  return {
    account: display(h.account), provider: h.provider,
    mode: h.mode && display(h.mode), modes: h.modes?.map(choice), image: h.image, version: h.version && display(h.version),
    suggestion: h.suggestion && displayText(h.suggestion), steer: h.steer, model: h.model && display(h.model), models: h.models?.map(choice), modelOption: h.modelOption && display(h.modelOption),
    effort: effort && { id: display(effort.id), current: display(effort.current), choices: effort.choices.map(choice) },
    commands: h.commands?.map(({ name, description }) => ({ name: display(name), description: display(description) })),
    context: h.context && { used: h.context.used, size: h.context.size },
    background: h.background?.map(({ id, name, startedAt }) => ({ id: display(id), name: display(name), startedAt }))
  }
}

/** The name of a file in the project. Other files have none. */
export function localName(cwd: string, path: string) {
  const file = resolve(cwd, path)
  if (inside(cwd, file)) return display(relative(cwd, file).split(sep).join('/'))
}

export function project(item: ChatItem, cwd: string, folders: string[] = []): ChatItem {
  const local = (path: string) => localName(cwd, path)
  const { id } = item
  switch (item.kind) {
    case 'assistant': return { id, kind: item.kind, streaming: item.streaming, markdown: displayText(item.markdown), ...(item.bookmark && { bookmark: true }) }
    case 'image': return { id, kind: item.kind, ...(item.label !== undefined && { label: display(item.label) }) }
    case 'user': {
      const tasks = endedTasks(item.text)
      if (tasks) return { id, kind: item.kind, text: '', attachments: [], tasks }
      return { id, kind: item.kind, text: displayText(item.text), ...(item.fork && { fork: true }), ...(item.rewind && { rewind: true }),
        attachments: item.attachments.map(({ type, name, open, key }) => ({ type, name: display(name, [cwd, ...folders]), ...(open && { open }), ...(key && { key }) })) }
    }
    case 'thinking': return { id, kind: item.kind, streaming: item.streaming, text: displayText(item.text) }
    case 'notice': return { id, kind: item.kind, text: displayText(item.text) }
    case 'question': return {
      id, kind: item.kind, message: displayText(item.message), external: item.external, state: item.state, answers: item.answers?.map(displayText),
      fields: item.fields.map(({ title, description, type, options, required, integer }) => ({ type, required, integer, title: displayText(title),
        description: description && displayText(description),
        options: options?.map(o => ({ label: displayText(o.label), description: o.description && displayText(o.description) })) }))
    }
    case 'permission': return {
      kind: item.kind, id: item.id, title: displayText(item.title), toolCallId: item.id, tool: item.tool, toolKind: item.toolKind,
      ...(item.command && { command: displayText(item.command) }), ...(item.about && { about: displayText(item.about) }),
      ...(item.plan && { plan: displayText(item.plan) }),
      options: item.options.map(({ kind, name }, index) => ({ kind, name: displayText(name), optionId: String(index) })),
      ...(item.reviewing && { reviewing: true }),
      resolved: item.resolved === undefined ? undefined : String(item.options.findIndex(o => o.optionId === item.resolved))
    }
    case 'tool': return {
      id: item.id, kind: item.kind, toolKind: item.toolKind, title: displayText(item.title), status: item.status,
      output: item.output && displayText(item.output),
      ...(item.about && { about: displayText(item.about) }), ...(item.plan && { plan: displayText(item.plan) }),
      ...(item.images && { images: item.images.map(({ label, revision }) =>
        label === undefined ? { revision } : { label: display(label), revision }) }),
      locations: item.locations.flatMap(({ path, line }) => {
        const name = local(path)
        return name ? [{ path: name, line }] : []
      }),
      diffs: item.diffs?.flatMap(({ path, added, removed, diffId, preview, rewound }) => {
        const name = local(path)
        if (!name || /[\\\p{Cc}]/u.test(name)) return []
        return [{ path: name, added, removed, diffId, preview: validPreview(preview) ? preview : undefined, ...(rewound && { rewound }) }]
      })
    }
    case 'plan': return { id, kind: item.kind, entries: item.entries.map(({ content, priority, status }) =>
      ({ priority, status, content: displayText(content) })) }
    case 'subagent': return { id, kind: item.kind, name: displayText(item.name), task: displayText(item.task), state: item.state }
    case 'auth': return { kind: item.kind, id: item.id, state: item.state }
    case 'error': return { id, kind: item.kind, ...(item.quota && { quota: true }), retryable: item.retryable, message: displayText(item.message) }
  }
}

export class PatchQueue {
  private timer?: NodeJS.Timeout
  private dirty = new Map<string, Set<number>>()
  constructor(private readonly flush: (changes: Map<string, Set<number>>) => void) {}

  schedule(tab?: string, index?: number) {
    if (tab && index !== undefined) {
      if (!this.dirty.has(tab)) this.dirty.set(tab, new Set())
      this.dirty.get(tab)!.add(index)
    }
    this.timer ??= setTimeout(() => {
      const batch = this.dirty
      this.dirty = new Map()
      this.timer = undefined
      this.flush(batch)
    }, 33)
  }

  dispose() {
    clearTimeout(this.timer)
    this.timer = undefined
    this.dirty.clear()
  }
}
