import { isAbsolute, relative, resolve } from 'node:path'
import { inside } from '../core/safePath'
import type { Header, Choice, TabUsage } from './protocol'
import type { ChatItem } from './model'

// Filter the accumulated item, never individual deltas. Keep metadata, ACP ids,
// raw tool input and unverified file locations on the host.
export function display(text: string, roots: readonly string[] = []) {
  return text.replace(/\b(?:ghp_|sk-|ya29\.|AIza|GOCSPX-|eyJ)[\w./+=-]+/g, '[redacted]')
    .replace(/(?<![\w.:/])(?:\/(?:[^\s"'<>\x60/]+\/)+[^\s"'<>\x60/]*|(?:[a-z]:[\\/]|\\\\)[^\s"'<>\x60]+)/gi,
      path => isAbsolute(path) && roots.some(root => inside(root, path)) ? path : '[…]')
}

export function projectUsage({ plan, windows }: TabUsage): TabUsage {
  const result: TabUsage = {}
  if (plan) result.plan = display(plan)
  if (windows) result.windows = windows.map(({ label, usedPercent, resetsAt, remainingAmount, disabled, windowMinutes }, i) =>
    ({ key: String(i), label: display(label), usedPercent, resetsAt, remainingAmount, disabled, windowMinutes }))
  return result
}

export function projectHeader(h: Header): Header {
  const choices = (values?: Choice[]) => values?.map(({ id, name }) => ({ id: display(id), name: display(name) }))
  return {
    account: display(h.account), provider: h.provider, ...projectUsage(h),
    mode: h.mode && display(h.mode), modes: choices(h.modes), image: h.image,
    model: h.model && display(h.model), models: choices(h.models), modelOption: h.modelOption && display(h.modelOption),
    commands: h.commands?.map(({ name, description }) => ({ name: display(name), description: display(description) })),
    context: h.context && { used: h.context.used, size: h.context.size }
  }
}

export function project(item: ChatItem, cwd: string, folders: string[] = []): ChatItem {
  const clean = (text: string) => display(text, [cwd, ...folders])
  const local = (path: string) => {
    const file = resolve(cwd, path)
    if (inside(cwd, file)) return clean(relative(cwd, file))
  }
  const { id } = item
  switch (item.kind) {
    case 'assistant': return { id, kind: item.kind, streaming: item.streaming, markdown: clean(item.markdown) }
    case 'user': return { id, kind: item.kind, text: clean(item.text), attachments: item.attachments.map(({ type, name }) => ({ type, name: clean(name) })) }
    case 'thinking': return { id, kind: item.kind, streaming: item.streaming, text: clean(item.text) }
    case 'notice': return { id, kind: item.kind, text: clean(item.text) }
    case 'permission': return {
      kind: item.kind, id: item.id, title: clean(item.title), toolCallId: item.id,
      options: item.options.map(({ kind, name }, index) => ({ kind, name: clean(name), optionId: String(index) })),
      resolved: item.resolved === undefined ? undefined : String(item.options.findIndex(o => o.optionId === item.resolved))
    }
    case 'tool': return {
      id: item.id, kind: item.kind, toolKind: item.toolKind, title: clean(item.title), status: item.status,
      output: item.output && clean(item.output),
      locations: item.locations.flatMap(({ path, line }) => {
        const name = local(path)
        return name ? [{ path: name, line }] : []
      }),
      diffs: item.diffs?.flatMap(({ path, added, removed, diffId }) => {
        const name = local(path)
        return name ? [{ path: name, added, removed, diffId }] : []
      })
    }
    case 'plan': return { id, kind: item.kind, entries: item.entries.map(({ content, priority, status }) =>
      ({ priority, status, content: clean(content) })) }
    case 'subagent': return { id, kind: item.kind, name: clean(item.name), task: clean(item.task), state: clean(item.state) }
    case 'auth': return { kind: item.kind, id: item.id, state: item.state }
    case 'error': return { id, kind: item.kind, retryable: item.retryable, message: clean(item.message) }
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
