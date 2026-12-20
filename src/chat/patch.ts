import { isAbsolute, relative, resolve } from 'node:path'
import { inside } from '../core/safePath'
import { redact } from '../core/log'
import type { ChatItem } from './model'

// Filter the accumulated item, never individual deltas. Keep metadata, ACP ids,
// raw tool input and unverified file locations on the host.
export function display(text: string) {
  return redact(text, text.length).replace(/(?:[A-Za-z]:[\\/]|\\\\|(?<![\w.])\/)[^\s"'<>]*/g, '[…]')
}

export function project(item: ChatItem, cwd: string): ChatItem {
  switch (item.kind) {
    case 'assistant': return { ...item, markdown: display(item.markdown) }
    case 'user': return { ...item, text: display(item.text), attachments: [] }
    case 'thinking': case 'notice': return { ...item, text: display(item.text) }
    case 'permission': return {
      kind: item.kind, id: item.id, title: display(item.title), toolCallId: item.id,
      options: item.options.map(({ kind, name }, index) => ({ kind, name: display(name), optionId: String(index) })),
      resolved: item.resolved === undefined ? undefined : String(item.options.findIndex(o => o.optionId === item.resolved))
    }
    case 'tool': return {
      id: item.id, kind: item.kind, toolKind: item.toolKind, title: display(item.title), status: item.status,
      output: item.output && display(item.output),
      locations: item.locations.flatMap(({ path, line }) => {
        const file = resolve(cwd, path)
        const name = relative(cwd, file)
        return inside(cwd, file) && !isAbsolute(name) ? [{ path: display(name), line }] : []
      })
    }
    case 'plan': return { ...item, entries: item.entries.map(e => ({ ...e, content: display(e.content) })) }
    case 'subagent': return { ...item, name: display(item.name), task: display(item.task), state: display(item.state) }
    case 'auth': return { kind: item.kind, id: item.id, state: item.state }
    case 'error': return { ...item, message: display(item.message) }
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
