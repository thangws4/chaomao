import { l10n } from 'vscode'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { inside } from '../core/safePath'
import type { UsageWindow } from '../core/types'
import type { Header, Choice, TabUsage } from './protocol'
import type { ChatItem } from './model'

import { displayText } from './preview'
import { validPreview } from './validation'

// Filter the accumulated item, never individual deltas. Keep metadata, ACP ids,
// raw tool input and unverified file locations on the host.
// Free text (model output, tool output, editor selection) stays verbatim apart from
// token-shaped secrets: rewriting paths there corrupts code such as `fetch('/api/x')`.
export { displayText }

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

// Host-side usage projection keeps provider keys: live updates may carry only the
// windows that changed, so they are merged by key (replace, keep the rest in order).
export function mergeWindows(base: readonly UsageWindow[] = [], next: readonly UsageWindow[] = []): UsageWindow[] {
  const now = Date.now()
  const current = new Map<string, UsageWindow>()
  for (const w of [...base, ...next]) {
    if (w.resetsAt === undefined || w.resetsAt > now) current.set(w.key, w)
  }
  return [...current.values()]
}

export function projectHeader(h: Header): Header {
  const choices = (values?: Choice[]) => values?.map(({ id, name }) => ({ id: display(id), name: display(name) }))
  const usage = projectUsage(h)
  // Provider window keys stay on the host (the sidebar merges by them); the chat webview gets positions.
  if (usage.windows) usage.windows = usage.windows.map((w, i) => {
    // v1 normally derives these labels from the key, which stays on the host.
    const fallback = w.key === 'codex:primary' ? l10n.t('Chính') : w.key === 'codex:secondary' ? l10n.t('Phụ') : ''
    return { ...w, key: String(i), label: w.label || (w.windowMinutes ? '' : fallback) }
  })
  return {
    account: display(h.account), provider: h.provider, ...usage,
    mode: h.mode && display(h.mode), modes: choices(h.modes), image: h.image,
    model: h.model && display(h.model), models: choices(h.models), modelOption: h.modelOption && display(h.modelOption),
    commands: h.commands?.map(({ name, description }) => ({ name: display(name), description: display(description) })),
    context: h.context && { used: h.context.used, size: h.context.size }
  }
}

export function project(item: ChatItem, cwd: string, folders: string[] = []): ChatItem {
  const local = (path: string) => {
    const file = resolve(cwd, path)
    if (inside(cwd, file)) return display(relative(cwd, file).split(sep).join('/'))
  }
  const { id } = item
  switch (item.kind) {
    case 'assistant': return { id, kind: item.kind, streaming: item.streaming, markdown: displayText(item.markdown) }
    case 'user': return { id, kind: item.kind, text: displayText(item.text),
      attachments: item.attachments.map(({ type, name }) => ({ type, name: display(name, [cwd, ...folders]) })) }
    case 'thinking': return { id, kind: item.kind, streaming: item.streaming, text: displayText(item.text) }
    case 'notice': return { id, kind: item.kind, text: displayText(item.text) }
    case 'permission': return {
      kind: item.kind, id: item.id, title: displayText(item.title), toolCallId: item.id,
      options: item.options.map(({ kind, name }, index) => ({ kind, name: displayText(name), optionId: String(index) })),
      resolved: item.resolved === undefined ? undefined : String(item.options.findIndex(o => o.optionId === item.resolved))
    }
    case 'tool': return {
      id: item.id, kind: item.kind, toolKind: item.toolKind, title: displayText(item.title), status: item.status,
      output: item.output && displayText(item.output),
      locations: item.locations.flatMap(({ path, line }) => {
        const name = local(path)
        return name ? [{ path: name, line }] : []
      }),
      diffs: item.diffs?.flatMap(({ path, added, removed, diffId, preview }) => {
        const name = local(path)
        if (!name || /[\\\p{Cc}]/u.test(name)) return []
        return [{ path: name, added, removed, diffId, preview: validPreview(preview) ? preview : undefined }]
      })
    }
    case 'plan': return { id, kind: item.kind, entries: item.entries.map(({ content, priority, status }) =>
      ({ priority, status, content: displayText(content) })) }
    case 'subagent': return { id, kind: item.kind, name: displayText(item.name), task: displayText(item.task), state: item.state }
    case 'auth': return { kind: item.kind, id: item.id, state: item.state }
    case 'error': return { id, kind: item.kind, retryable: item.retryable, message: displayText(item.message) }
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
