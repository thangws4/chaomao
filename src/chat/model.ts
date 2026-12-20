import type { AvailableCommand, PermissionOption, PlanEntry, SessionConfigOption, SessionUpdate, ToolCallStatus, ToolKind } from '@agentclientprotocol/sdk/unstable'
import { l10n } from 'vscode'

export const outputLimit = 20 * 1024

export type Attachment = { name: string; uri: string }
export type ChatItem =
  | { kind: 'user'; id: string; text: string; attachments: Attachment[] }
  | { kind: 'assistant'; id: string; markdown: string; streaming: boolean }
  | { kind: 'thinking'; id: string; text: string; streaming: boolean }
  | { kind: 'tool'; id: string; toolKind: ToolKind; title: string; status: ToolCallStatus;
      locations: { path: string; line?: number }[]; output?: string;
      diffs?: { path: string; added: number; removed: number; diffId: string }[] }
  | { kind: 'plan'; id: string; entries: Pick<PlanEntry, 'content' | 'priority' | 'status'>[] }
  | { kind: 'permission'; id: string; toolCallId: string; title: string;
      options: Pick<PermissionOption, 'optionId' | 'name' | 'kind'>[]; resolved?: string }
  | { kind: 'subagent'; id: string; name: string; task: string; state: string }
  | { kind: 'auth'; id: string; state: 'unauthenticated' }
  | { kind: 'error'; id: string; message: string; retryable: boolean }
  | { kind: 'notice'; id: string; text: string }

function clip(text: string) {
  const bytes = Buffer.from(text)
  if (bytes.length <= outputLimit) return text
  let end = outputLimit - 3
  while ((bytes[end] & 0xc0) === 0x80) end--
  return bytes.subarray(0, end).toString() + '…'
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function steps(input: unknown) {
  if (!record(input) || !Array.isArray(input.steps)) return
  const entries: PlanEntry[] = []
  for (const step of input.steps) {
    if (!record(step) || typeof step.title !== 'string') return
    const status = step.status === 'done' ? 'completed' : step.status === 'in_progress' ? 'in_progress' : 'pending'
    const content = step.status === 'failed' ? l10n.t('Thất bại · {0}', step.title) :
      step.status === 'skipped' ? l10n.t('Đã bỏ qua · {0}', step.title) : step.title
    entries.push({ content, priority: 'medium', status })
  }
  return entries
}

export class Transcript {
  readonly items: ChatItem[] = []
  private readonly tools = new Map<string, number>()
  private readonly stepTools = new Set<string>()
  private plan?: number
  private chunk?: { index: number; messageId?: string | null }
  configOptions: SessionConfigOption[] = []
  commands: AvailableCommand[] = []
  usage?: { used: number; size: number }
  mode?: string
  constructor(private readonly change: (index: number) => void) {}

  get nextId() { return String(this.items.length) }

  put(item: ChatItem) {
    const index = Number(item.id)
    this.items[index] = item
    this.change(index)
  }

  finish() {
    if (!this.chunk) return
    const item = this.items[this.chunk.index]
    if (item.kind === 'assistant' || item.kind === 'thinking') this.put({ ...item, streaming: false })
    this.chunk = undefined
  }

  begin(text: string) {
    this.finish()
    this.plan = undefined
    this.put({ kind: 'user', id: this.nextId, text, attachments: [] })
  }

  update(u: SessionUpdate) {
    switch (u.sessionUpdate) {
      case 'session_info_update': {
        const codex = u._meta?.codex
        const error = record(codex) && codex.error
        if (!record(error) || typeof error.message !== 'string') return
        this.finish()
        const retryable = error.willRetry === true
        // Never send the arbitrary error string (which can contain account data).
        this.put({ kind: 'error', id: this.nextId, retryable, message: retryable ?
          l10n.t('Codex gặp lỗi và sẽ thử lại.') : l10n.t('Codex gặp lỗi trong lượt này.') })
        return
      }
      case 'available_commands_update': this.commands = u.availableCommands; return
      case 'usage_update': this.usage = { used: u.used, size: u.size }; return
      case 'config_option_update': this.configOptions = u.configOptions; return
      case 'current_mode_update': this.mode = u.currentModeId; return
      case 'agent_message_chunk':
      case 'user_message_chunk':
      case 'agent_thought_chunk': {
        if (u.content.type !== 'text') return
        const kind = u.sessionUpdate === 'user_message_chunk' ? 'user' :
          u.sessionUpdate === 'agent_message_chunk' ? 'assistant' : 'thinking'
        const prev = this.chunk && this.items[this.chunk.index]
        if (prev?.kind !== kind || this.chunk?.messageId !== u.messageId) this.finish()
        const id = this.chunk ? String(this.chunk.index) : this.nextId
        const text = (prev && this.chunk && ('text' in prev || 'markdown' in prev)
          ? ('markdown' in prev ? prev.markdown : prev.text) : '') + u.content.text
        this.chunk = { index: Number(id), messageId: u.messageId }
        if (kind === 'user') {
          this.plan = undefined
          this.put({ id, kind, text, attachments: [] })
        } else if (kind === 'assistant') this.put({ id, kind, markdown: text, streaming: true })
        else this.put({ id, kind, text, streaming: true })
        return
      }
      case 'tool_call':
      case 'tool_call_update': {
        this.finish()
        if (u.name === 'update_steps' || this.stepTools.has(u.toolCallId)) {
          const entries = steps(u.rawInput)
          if (entries) {
            this.stepTools.add(u.toolCallId)
            this.update({ sessionUpdate: 'plan', entries })
            return
          }
          if (this.stepTools.has(u.toolCallId)) return
        }
        const index = this.tools.get(u.toolCallId) ?? this.items.length
        this.tools.set(u.toolCallId, index)
        const last = this.items[index]
        const prior = last?.kind === 'tool' ? last : undefined
        const output = u.content?.flatMap(c => c.type === 'content' && c.content.type === 'text' ? [c.content.text] : []).join('\n')
        this.put({ id: String(index), kind: 'tool', title: u.title ?? prior?.title ?? u.kind ?? 'Tool',
          toolKind: u.kind ?? prior?.toolKind ?? 'other', status: u.status ?? prior?.status ?? 'pending',
          locations: u.locations?.map(({ path, line }) => ({ path, line: line ?? undefined })) ?? prior?.locations ?? [],
          output: output != null ? clip(output) : typeof u.rawOutput === 'string' ? clip(u.rawOutput) : prior?.output })
        return
      }
      case 'plan':
        this.finish()
        this.plan ??= this.items.length
        this.put({ id: String(this.plan), kind: 'plan', entries: u.entries.map(({ content, priority, status }) => ({ content, priority, status })) })
        return
      case 'notice':
        this.finish()
        this.put({ id: this.nextId, kind: 'notice', text: [u.title, u.description].filter(Boolean).join('\n') })
    }
  }
}
