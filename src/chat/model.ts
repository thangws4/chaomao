import type { AvailableCommand, PermissionOption, PlanEntry, SessionConfigOption, SessionUpdate, ToolCallStatus, ToolKind } from '@agentclientprotocol/sdk/unstable'
import { replayed } from './mentions'
import { preview } from './preview'
import type { QuestionField } from './questions'
import type { DiffPreview } from './validation'
import { diffLines } from 'diff'
import { TranscriptImages } from './ui/media'

export const outputLimit = 20 * 1024

/** The hint about the open file that `prepare` adds. A loaded conversation shows only what the user wrote. */
const openNote = /\n\n\(In my editor, may not be related: "(?:[^"\\]|\\.)*"(?:, lines \d+-\d+ selected)?\)$/
/** `open`: the file was only open in the editor. `key`: a file outside the project that the user picked. */
export type AttachmentLabel = { type: 'file' | 'image'; name: string; open?: true; key?: string }
export type ToolDiff = { path: string; oldText: string; newText: string }
export type SubagentState = 'pending' | 'running' | 'idle' | 'requires_action' | 'completed' | 'failed' |
  'cancelled' | 'disconnected' | 'unknown'
/** A task whose result Chaomao sent to the main agent. */
export type EndedTask = { title: string; agent: string; done: boolean }
export type ChatItem =
  /** `fork` and `rewind` say that the conversation can continue, or the code can return, to before this message.
   * `tasks`: Chaomao sent it, not the user. Only the webview gets this field. */
  | { kind: 'user'; id: string; text: string; attachments: AttachmentLabel[]; fork?: boolean; rewind?: boolean; tasks?: EndedTask[] }
  | { kind: 'assistant'; id: string; markdown: string; streaming: boolean; bookmark?: boolean }
  | { kind: 'image'; id: string; label?: string }
  | { kind: 'thinking'; id: string; text: string; streaming: boolean }
  | { kind: 'tool'; id: string; toolKind: ToolKind; title: string; status: ToolCallStatus;
      locations: { path: string; line?: number }[]; output?: string;
      /** What a command is for, in the words of the agent. */
      about?: string;
      /** The title of a plan. The text is in `Transcript.plans`. */
      plan?: string;
      images?: { label?: string; revision: number }[];
      diffs?: { path: string; added: number; removed: number; diffId: string; preview?: DiffPreview;
        /** The user took this change back. */
        rewound?: boolean }[] }
  | { kind: 'plan'; id: string; entries: Pick<PlanEntry, 'content' | 'priority' | 'status'>[] }
  /** `external` marks a form that comes from an MCP server instead of the agent. */
  | { kind: 'question'; id: string; message: string; fields: QuestionField[]; external?: boolean; state?: 'answered' | 'skipped'; answers?: string[] }
  /** `tool` is the item that shows what the permission is for. */
  | { kind: 'permission'; id: string; toolCallId: string; title: string; tool?: string;
      toolKind?: ToolKind; command?: string; about?: string; plan?: string;
      options: Pick<PermissionOption, 'optionId' | 'name' | 'kind'>[]; resolved?: string;
      /** The user edits the change in an editor tab. */
      reviewing?: boolean }
  | { kind: 'subagent'; id: string; name: string; task: string; state: SubagentState }
  | { kind: 'auth'; id: string; state: 'unauthenticated' }
  | { kind: 'error'; quota?: boolean; id: string; message: string; retryable: boolean }
  | { kind: 'notice'; boundary?: boolean; lazy?: boolean; id: string; text: string }

/** Finds the plan and the description that Claude puts in the input of a tool. */
export function toolInput(value: unknown) {
  const input = value && typeof value === 'object' ? value as Record<string, unknown> : {}
  const text = (key: string) => typeof input[key] === 'string' && input[key].trim() ? input[key] : undefined
  const plan = text('plan')
  return { command: text('command'), about: text('description')?.slice(0, 300), plan,
    planTitle: plan && (/^#+\s+(.+)$/m.exec(plan)?.[1] ?? plan.trim().split('\n')[0]).replace(/[*`]/g, '').slice(0, 100) }
}

/** Adapters wrap the output of a command in a code fence. */
function unfence(text: string) {
  return /^\s*(`{3,})[^\n]*\n([\s\S]*?)\n?\1\s*$/.exec(text)?.[2] ?? text
}

function clip(text: string) {
  const bytes = Buffer.from(text)
  if (bytes.length <= outputLimit) return text
  let end = outputLimit - 3
  while ((bytes[end] & 0xc0) === 0x80) end--
  return bytes.subarray(0, end).toString() + '…'
}

export class Transcript {
  readonly items: ChatItem[] = []
  private readonly tools = new Map<string, number>()
  private readonly images = new TranscriptImages()
  readonly diffs = new Map<string, ToolDiff>()
  /** Complete plans, by the index of their item. */
  readonly plans = new Map<number, string>()
  /** What the session can do with the messages of the user. */
  can: { fork?: 'cursor' | 'reply' | false; rewind?: boolean } = {}
  /** The ID of the last response to the newest message of the user. */
  private reply?: string
  /** The place before a message in the history of the CLI, and the ID of the message, by the index of its item. */
  readonly marks = new Map<number, { cursor?: string; message?: string }>()
  private diffSequence = 0
  private plan?: number
  private chunk?: { index: number; messageId?: string | null }
  configOptions: SessionConfigOption[] = []
  commands: AvailableCommand[] = []
  usage?: { used: number; size: number }
  mode?: string
  /** The next message that the agent expects from the user. */
  suggestion?: string
  /** `local` gives the place of a file in the folder that the user opened. */
  constructor(private readonly change: (index: number) => void, private readonly local = (path: string) => path) {}

  get nextId() { return String(this.items.length) }

  tool(callId: string) {
    const index = this.tools.get(callId)
    return index === undefined ? undefined : String(index)
  }

  image(id: number, index?: number) {
    const entry = this.items[id]
    if (index === undefined ? entry?.kind === 'image' : entry?.kind === 'tool') return this.images.get(id, index ?? 0)
  }

  put(item: ChatItem) {
    const index = Number(item.id)
    this.items[index] = item
    this.change(index)
  }

  private putUser(index: number, text: string, attachments: AttachmentLabel[]) {
    if (index === this.items.length) {
      if (this.can.fork === 'reply' && this.reply) this.marks.set(index, { cursor: this.reply })
      this.reply = undefined
    }
    const mark = this.marks.get(index)
    // Nothing is before the first message, so its fork is a new conversation.
    const fork = this.can.fork && (mark?.cursor || !this.items.slice(0, index).some(item => item.kind === 'user'))
    this.put({ kind: 'user', id: String(index), text, attachments, ...(fork && { fork: true }), ...(this.can.rewind && mark?.message && { rewind: true }) })
  }

  /** Adds what the CLI says about the newest message of the user. The first value stays. */
  mark(value: { cursor?: string; message?: string }) {
    let index = this.items.length - 1
    while (index > 0 && this.items[index].kind !== 'user') index--
    const item = this.items[index]
    if (item?.kind !== 'user') return
    this.marks.set(index, { ...value, ...this.marks.get(index) })
    this.putUser(index, item.text, item.attachments)
  }

  finish() {
    if (!this.chunk) return
    const item = this.items[this.chunk.index]
    if (item.kind === 'assistant' || item.kind === 'thinking') this.put({ ...item, streaming: false })
    this.chunk = undefined
  }

  begin(text: string, attachments: AttachmentLabel[] = []) {
    this.finish()
    this.plan = undefined
    this.suggestion = undefined
    this.putUser(this.items.length, text, attachments)
  }

  private measure(index: number, diff: ToolDiff) {
    const { path, oldText, newText } = diff
    const changes = diffLines(oldText, newText, { timeout: 25 })
    if (!changes) return []
    const diffId = index + '-' + this.diffSequence++
    this.diffs.set(diffId, diff)
    let added = 0, removed = 0
    for (const change of changes) {
      if (change.added) added += change.count
      if (change.removed) removed += change.count
    }
    return [{ path, added, removed, diffId, preview: preview(path, changes, oldText, newText) }]
  }

  /** Adds changes that the CLI did not report with the tool call. */
  attach(index: number, files: ToolDiff[]) {
    const item = this.items[index]
    if (item?.kind !== 'tool') return
    const diffs = files.flatMap(file => this.measure(index, file))
    if (diffs.length) this.put({ ...item, diffs: [...item.diffs ?? [], ...diffs] })
  }

  /** The files are back at their content before an item, so later changes are gone and earlier ones are there. */
  rewind(index: number, restored: (path: string) => boolean) {
    for (const item of this.items) {
      if (item.kind !== 'tool' || !item.diffs?.some(diff => restored(diff.path))) continue
      this.put({ ...item, diffs: item.diffs.map(({ rewound, ...diff }) =>
        (restored(diff.path) ? Number(item.id) > index : rewound) ? { ...diff, rewound: true } : diff) })
    }
  }

  update(u: SessionUpdate) {
    switch (u.sessionUpdate) {
      case 'available_commands_update': this.commands = u.availableCommands; return
      case 'usage_update': this.usage = { used: u.used, size: u.size }; return
      case 'config_option_update': this.configOptions = u.configOptions; return
      case 'current_mode_update': this.mode = u.currentModeId; return
      case 'cursor_update':
        // Both adapters name the place before a message like this. Their other cursors follow a response.
        if (u.capabilities?.fork && u.cursorId.startsWith('before:')) this.mark({ cursor: u.cursorId })
        return
      case 'prompt_suggestions_update':
        this.suggestion = u.suggestions[0]?.prompt.flatMap(c => c.type === 'text' ? [c.text] : []).join('\n').trim().slice(0, 2000) || undefined
        return
      case 'agent_message_chunk':
      case 'user_message_chunk':
      case 'agent_thought_chunk': {
        if (u.sessionUpdate !== 'user_message_chunk' && u.messageId) this.reply = u.messageId
        if (u.content.type !== 'text') {
          if (u.sessionUpdate !== 'agent_message_chunk') return
          const id = this.nextId
          const images = this.images.replace(Number(id), u.content)
          if (images) {
            this.finish()
            const { label } = images[0]
            this.put({ kind: 'image', id, ...(label !== undefined && { label }) })
          }
          return
        }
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
          const { text: written, attachments } = replayed(text.replace(openNote, ''))
          this.putUser(Number(id), written, [...prev?.kind === 'user' && this.items[Number(id)] === prev ? prev.attachments : [], ...attachments])
          if (u.messageId) this.mark({ message: u.messageId })
        } else if (kind === 'assistant') this.put({ id, kind, markdown: text, streaming: true })
        else this.put({ id, kind, text, streaming: true })
        return
      }
      case 'tool_call':
      case 'tool_call_update': {
        this.finish()
        const index = this.tools.get(u.toolCallId) ?? this.items.length
        this.tools.set(u.toolCallId, index)
        const last = this.items[index]
        const prior = last?.kind === 'tool' ? last : undefined
        const images = u.content ? this.images.replace(index, u.content) : prior?.images
        const output = u.content?.flatMap(c => c.type === 'content' && c.content.type === 'text' ? [c.content.text] : []).join('\n')
        const diffs = u.content?.flatMap(c => {
          if (c.type !== 'diff') return []
          return this.measure(index, { path: this.local(c.path), oldText: c.oldText ?? '', newText: c.newText })
        })
        const input = toolInput(u.rawInput)
        const about = (u.kind ?? prior?.toolKind) === 'execute' && input.about || prior?.about
        const plan = (u.kind ?? prior?.toolKind) === 'switch_mode' && input.planTitle || prior?.plan
        if (plan && input.plan) this.plans.set(index, input.plan)
        const replacesDiffs = u.content?.some(c => c.type === 'diff')
        if (replacesDiffs) for (const diff of prior?.diffs ?? []) this.diffs.delete(diff.diffId)
        this.put({ id: String(index), diffs: replacesDiffs ? diffs : prior?.diffs, kind: 'tool', title: u.title ?? prior?.title ?? u.kind ?? 'Tool',
          ...(images && { images }), ...(about && { about }), ...(plan && { plan }),
          toolKind: u.kind ?? prior?.toolKind ?? 'other', status: u.status ?? prior?.status ?? 'pending',
          locations: u.locations?.map(({ path, line }) => ({ path: this.local(path), line: line ?? undefined })) ?? prior?.locations ?? [],
          output: output != null ? clip((u.kind ?? prior?.toolKind) === 'execute' ? unfence(output) : output) : typeof u.rawOutput === 'string' ? clip(u.rawOutput) : prior?.output })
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
