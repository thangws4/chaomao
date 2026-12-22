import { constants } from 'node:fs'
import { open, type FileHandle } from 'node:fs/promises'
import { stripVTControlCharacters } from 'node:util'
import { record } from './agents/common'

export type Step = { kind: 'command' | 'tool' | 'message'; text: string; failed?: boolean }
const tailLimit = 8192
const chunkLimit = 8 * 1024 * 1024
const text = (value: unknown) => typeof value === 'string' && value.trim() ? value.trim() : undefined

// These paths come from the CLI, so another process may have replaced them.
// Do not follow links, block on pipes, or read files of another user.
async function read<T>(path: string, use: (file: FileHandle, size: number, modified: number) => Promise<T>) {
  try {
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    try {
      const info = await file.stat()
      if (!info.isFile() || (process.getuid && info.uid !== process.getuid())) return
      return await use(file, info.size, info.mtimeMs)
    } finally { await file.close() }
  } catch { /* not written yet, or already removed */ }
}

/** The end of a file that changed after `since`. */
export function tail(path: string, since = 0) {
  return read(path, async (file, size, modified) => {
    if (modified < since) return
    const start = Math.max(0, size - tailLimit)
    const { buffer, bytesRead } = await file.read(Buffer.alloc(Math.min(size, tailLimit)), 0, undefined, start)
    const value = buffer.toString('utf8', 0, bytesRead)
    // The start of a cut tail can be the middle of a line or of a character.
    return stripVTControlCharacters(start ? value.slice(value.indexOf('\n') + 1).replace(/^\uFFFD+/, '') : value).trim()
  })
}

/** Reads a growing JSONL log. Each call parses only the new complete lines. */
abstract class Log {
  model?: string
  effort?: string
  prompt?: string
  readonly steps: Step[] = []
  private offset = 0
  private busy?: Promise<void>

  constructor(private readonly path: string) {}
  protected abstract row(row: Record<string, unknown>): void
  /** Skips long rows that have no use here without parsing them. */
  protected abstract wanted(line: string): boolean

  update() {
    return this.busy ??= read(this.path, async (file, size) => {
      while (this.offset < size) {
        const { buffer, bytesRead } = await file.read(Buffer.alloc(Math.min(size - this.offset, chunkLimit)), 0, undefined, this.offset)
        const end = buffer.lastIndexOf(10, bytesRead - 1) + 1
        // Skip a single line that is larger than the whole chunk.
        if (!end) { if (bytesRead < chunkLimit) break; this.offset += bytesRead; continue }
        this.offset += end
        for (const line of buffer.toString('utf8', 0, end).split('\n')) {
          if (!line || !this.wanted(line)) continue
          try {
            const value: unknown = JSON.parse(line)
            if (record(value)) this.row(value)
          } catch { /* the rest of a skipped line */ }
        }
      }
    }).then(() => { this.busy = undefined })
  }

  protected step(kind: Step['kind'], value: unknown, failed = false) {
    const line = text(value)
    if (!line) return
    this.steps.push({ kind, text: line.slice(0, 600), ...(failed && { failed }) })
    if (this.steps.length > 60) this.steps.splice(0, this.steps.length - 60)
  }
}

export class CodexLog extends Log {
  id?: string
  parent?: string
  cwd?: string
  originator?: string
  tokens?: number
  state: 'running' | 'completed' | 'stopped' = 'running'
  startedAt?: number
  endedAt?: number

  protected wanted(line: string) {
    return /"type":"(?:event_msg|turn_context|session_meta)"/.test(line.slice(0, 200))
  }

  protected row({ type, payload, timestamp }: Record<string, unknown>) {
    if (!record(payload)) return
    const time = typeof timestamp === 'string' ? Date.parse(timestamp) : NaN
    if (type === 'session_meta') {
      this.id = text(payload.id)
      this.parent = text(payload.parent_thread_id)
      this.cwd = text(payload.cwd)
      this.originator = text(payload.originator)
      if (Number.isFinite(time)) this.startedAt = time
    } else if (type === 'turn_context') {
      this.model = text(payload.model) ?? this.model
      this.effort = text(payload.effort) ?? this.effort
    } else switch (payload.type) {
      case 'task_started': this.state = 'running'; this.endedAt = undefined; break
      case 'task_complete': case 'turn_aborted':
        this.state = payload.type === 'task_complete' ? 'completed' : 'stopped'
        if (Number.isFinite(time)) this.endedAt = time
        break
      case 'token_count': {
        const usage = record(payload.info) && payload.info.total_token_usage
        if (record(usage) && typeof usage.total_tokens === 'number') this.tokens = usage.total_tokens
        break
      }
      case 'item_completed': if (record(payload.item)) this.item(payload.item)
    }
  }

  private item(item: Record<string, unknown>) {
    const content = Array.isArray(item.content) ? item.content.map(c => record(c) ? text(c.text) : undefined).filter(Boolean).join('\n') : undefined
    switch (item.type) {
      case 'UserMessage': this.prompt ??= content?.slice(0, 4000); break
      case 'AgentMessage': this.step('message', content); break
      case 'CommandExecution': {
        const parsed: unknown = Array.isArray(item.parsed_cmd) ? item.parsed_cmd[0] : undefined
        this.step('command', record(parsed) ? parsed.cmd : Array.isArray(item.command) ? item.command.at(-1) : undefined,
          typeof item.exit_code === 'number' && item.exit_code !== 0)
        break
      }
      case 'FileChange': this.step('tool', 'Edit ' + (record(item.changes) ? Object.keys(item.changes).join(', ') : 'files')); break
      case 'WebSearch': case 'McpToolCall': case 'ImageView': this.step('tool', String(item.type).replace(/(?<=[a-z])(?=[A-Z])/g, ' '))
    }
  }
}

export class ClaudeLog extends Log {
  protected wanted(line: string) { return line.includes('"type":"assistant"') || (!this.prompt && line.includes('"type":"user"')) }

  protected row({ type, message, effort }: Record<string, unknown>) {
    if (!record(message)) return
    const blocks: unknown[] = Array.isArray(message.content) ? message.content : [{ type: 'text', text: message.content }]
    if (type === 'user') {
      this.prompt ??= blocks.map(b => record(b) && b.type === 'text' ? text(b.text) : undefined).filter(Boolean).join('\n').slice(0, 4000) || undefined
      return
    }
    if (type !== 'assistant') return
    // The CLI writes its own error rows with a placeholder instead of a model.
    const model = text(message.model)
    if (model && !model.startsWith('<')) this.model = model
    this.effort = text(effort) ?? this.effort
    for (const block of blocks) {
      if (!record(block)) continue
      if (block.type === 'text') this.step('message', block.text)
      if (block.type !== 'tool_use') continue
      const input = record(block.input) ? block.input : {}
      const target = text(input.command) ?? text(input.file_path) ?? text(input.pattern) ?? text(input.query) ??
        text(input.url) ?? text(input.description)
      if (block.name === 'Bash' && target) this.step('command', target)
      else this.step('tool', [block.name, target].filter(Boolean).join(' '))
    }
  }
}
