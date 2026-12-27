import { randomUUID } from 'node:crypto'
import { resolve as resolvePath } from 'node:path'
import { createTwoFilesPatch } from 'diff'
import { findChoice } from './catalog'
import { proposals, type Team } from './proposals'
import type { Answer, TaskSettings } from './validation'
import { formContent, readForm } from './questions'
import type { ClientContext, ContentBlock, CreateElicitationRequest, CreateElicitationResponse, ForkSessionResponse, ListSessionsResponse, SessionConfigOption, SessionUpdate, SetSessionConfigOptionResponse, LoadSessionResponse, NewSessionResponse, RequestPermissionRequest, RequestPermissionResponse } from '@agentclientprotocol/sdk/unstable'
import { RequestError } from '@agentclientprotocol/sdk/unstable'
import { l10n } from 'vscode'
import { realFolder, viaFolder } from '../core/safePath'
import { connect, type Exit } from './acpClient'
import { record } from './agents/common'
import { LaunchError, type AgentEvent, type AgentSink, type LaunchSpec } from './agents'
import { setTimeout as sleep } from 'node:timers/promises'
import type { FileEdit } from './edits'
import { EditorSync } from './editorSync'
import { toolInput, Transcript, type AttachmentLabel, type ChatItem, type ToolDiff } from './model'
import { queueLimit, type Attachment, type Choice, type Header, type Status, type TabUsage } from './protocol'
import { SharedTree, type Unclear, type Work } from './sharedTree'

const cancelled = { outcome: { outcome: 'cancelled' } } as const
const needsModeApproval = (mode: string) => mode !== 'default' && mode !== 'plan' && mode !== 'read-only'
/** The answers to a plan say which mode follows. */
const answersPlan = (optionId: string) => optionId.startsWith('exit-plan-')

export interface PromptAttachments { blocks: ContentBlock[]; labels: AttachmentLabel[] }
/** What the user typed, so that an unsent message can go back to the input box. */
export interface Draft { text: string; attachments?: Attachment[] }
/** Why the CLI ended, for the user. */
function ended(exit?: Exit) {
  if (exit?.signal === 'SIGKILL') return l10n.t('The system stopped it, possibly because the memory ran out.')
  if (exit?.signal) return l10n.t('It was stopped by {0}.', exit.signal)
  return exit?.code != null ? l10n.t('It ended with code {0}.', exit.code) : ''
}
/** The kind of an error for the log. Its message can repeat what the user wrote. */
function reason(error: unknown) {
  if (!(error instanceof RequestError)) return error instanceof Error ? error.name : 'unknown'
  const data = record(error.data) ? error.data : {}
  // The adapter of Codex says so when the process behind it has ended.
  return ['code ' + error.code, data.signal, data.exitCode].filter(v => typeof v === 'string' || typeof v === 'number').join(' · ')
}

/** A place in another conversation of the same account. */
export interface ForkPoint { sessionId: string; at: string }
export type SessionPurpose = 'new-primary' | 'restore-primary' | 'restore-empty'

function select(options: SessionConfigOption[], category: string) {
  const option = options.find(o => (o.category ?? o.id) === category)
  if (option?.type !== 'select') return
  const entries = option.options.flatMap(o => 'options' in o ? o.options : [o])
  // Claude also lists its model as "Default (recommended)", described by the name of the model, and selects that entry
  // when it opens a conversation again. Show only the model itself.
  const fallback = category === 'model' ? entries.find(o => o.value === 'default') : undefined
  const named = fallback && entries.find(o => o !== fallback && o.name === fallback.description)
  const choices = entries.filter(o => !named || o !== fallback).map(({ name, value }) => ({ name, id: value }))
  return { choices, id: option.id, current: named && option.currentValue === 'default' ? named.value : option.currentValue }
}

export class Session {
  readonly model: Transcript
  readonly createdAt = Date.now()
  proposalTool = false
  quota = false
  turnFailed = false
  turnStartedAt = 0
  // Settles once, even when startup is cancelled before initialize.
  private settle!: (ok: boolean) => void
  readonly opened = new Promise<boolean>(resolve => { this.settle = resolve })
  readonly lifetime = new AbortController()
  status: Status = 'starting'
  sessionId?: string
  mayHaveHistory = false
  private ctx?: ClientContext
  private spec?: LaunchSpec
  private turn?: AbortController
  // The CLI runs a turn. Without `turn`, it started that turn on its own.
  private cliTurn = false
  /** Messages that wait for the end of the turn. Each one gets a turn of its own, in this order. */
  private queue: { id: string; text: string; attachments?: PromptAttachments; draft?: Draft }[] = []
  private steerable = false
  /** The CLI has not said the ID of the last prompt. */
  private unnamed = false
  /** After the user stopped a turn that got no answer, the agent is asked to go on. */
  private again = false
  private exit?: Exit
  /** Receives a queued message that was not sent. */
  onDraft?: (draft: Draft) => void
  /** Opens the CLI with its browser tools. Set it before the start. */
  browser = false
  private expectedMode?: string
  /** A setting that changes during a turn. The next turn waits for it. */
  private changing?: { mode?: string; done: Promise<void> }
  /** Auto was asked for, and the adapter can choose another mode if the model has none. `settle` runs then. */
  private autoTransition?: { fallback: boolean; settle?: () => void }
  /** A refusal with instructions, until the turn that follows them has ended. */
  redirecting?: Promise<unknown>
  private modes?: Choice[]
  private canList = false
  canRename = false
  canRemove = false
  private readonly extra: Partial<Header> = {}
  private readonly keys = new Map<string, string>()
  private readonly sink: AgentSink = {
    put: (item, key) => {
      if (item.kind === 'error' && !item.retryable && (this.turn || this.cliTurn)) {
        this.turnFailed = true
        if (item.quota) this.quota = true
      }
      this.model.finish()
      const id = (key && this.keys.get(key)) || this.model.nextId
      if (key) this.keys.set(key, id)
      this.model.put({ ...item, id })
    },
    log: line => this.log(line),
    header: value => {
      if ('reconnecting' in value && value.reconnecting === this.extra.reconnecting) return
      if (value.mode !== undefined) {
        this.checkMode(value.mode)
        this.model.mode = value.mode
      }
      Object.assign(this.extra, value)
      this.change()
    },
    usage: value => { this.onUsage(value); this.change() },
    working: (active, failed) => this.working(active, failed),
    received: id => {
      // Later IDs in the same turn belong to messages that were added to it.
      if (!this.unnamed) return
      this.unnamed = false
      this.model.mark({ message: id })
    },
    login: () => this.requireLogin(),
    fail: message => this.fail(message)
  }
  get running() { return this.status === 'running' || this.status === 'permission' }
  // Restored history starts with status 'starting' even before an adapter is requested.
  get busy() {
    return !!this.task && !this.lifetime.signal.aborted && this.status !== 'idle' && this.status !== 'failed'
  }
  get hasQueuedPrompt() { return !!this.queue.length }
  get queued() { return this.queue.map(({ id, text, draft }) => ({ id, text: draft?.text ?? text })) }
  /** A background command can still edit files while the session is idle. */
  get mayWrite() {
    return this.busy || (!this.lifetime.signal.aborted && (!!this.extra.background?.length ||
      this.tasks().some(task => task.kind === 'agent' && task.state === 'running')))
  }
  private readonly pending = new Map<string, (answer?: number | Answer[]) => void>()
  /** What the tools of the open permission requests got from the agent, and what the user made of it. */
  private readonly inputs = new Map<string, { sent: unknown; edited?: Record<string, unknown> }>()
  private task?: Promise<void>
  private readonly tree?: SharedTree
  /** The tool calls of this turn that can write files. */
  private readonly works = new Map<string, Work>()
  /** The commands that go on after their call, by the ID of their task. */
  private readonly background = new Map<string, { work: Work; index: number; seen?: boolean }>()
  /** The changes that can be from this session or from another one. */
  unclear: readonly Unclear[] = []
  private readonly editor: EditorSync
  private timeout?: NodeJS.Timeout

  constructor(readonly cwd: string, private readonly change: (index?: number) => void,
    /** `always`: a problem, which the log keeps also without the setting for the traffic. */
    private readonly trace: (line: string, always?: boolean) => void, private readonly onUsage: (value: TabUsage) => void = () => {},
    private readonly turnEnded?: () => void,
    private readonly team?: Team, private readonly analysisOnly = false,
    private readonly canPrompt: () => boolean = () => true) {
    this.model = new Transcript(change, path => viaFolder(cwd, path))
    this.editor = new EditorSync(cwd)
    // A read-only task cannot change files.
    if (!analysisOnly) this.tree = SharedTree.of(cwd)
  }

  private log(line: string) { this.trace(new Date().toISOString() + ' ' + line, true) }

  /** Shows what a finished command changed. Edit tools report their own changes, which must not count again, also not for another session. */
  private track(update: SessionUpdate & { toolCallId: string }) {
    const { tree } = this, callId = update.toolCallId
    const index = Number(this.model.tool(callId))
    const item = this.model.items[index]
    if (!tree || !this.running || item?.kind !== 'tool') return
    let work = this.works.get(callId)
    const paths = item.diffs?.map(({ path }) => resolvePath(this.cwd, path))
    const reported = !!paths?.length, other = item.toolKind !== 'execute'
    if (other && !reported && !work?.weak && !this.spec?.mayWrite?.(update)) return
    const done = item.status === 'completed' || item.status === 'failed'
    // In a read-only sandbox, a command can write only after the user allows it.
    if (!work) this.works.set(callId, work = tree.begin(this, this.model.mode === 'read-only' ? 'waits' : done ? 'ended' : undefined))
    if (work.end || work.report) return
    work.weak = other
    work.paths = reported ? paths : undefined
    work.command = reported ? undefined : item.title
    const task = this.spec?.backgroundTask?.(update)
    if (task) this.background.set(task, { work, index })
    if (!done) return
    if ([...this.background.values()].some(b => b.work === work)) void tree.detach(work, files => this.attach(index, files))
    else void tree.finish(work).then(files => this.attach(index, files))
  }

  private attach(index: number, files: ToolDiff[]) {
    if (files.length && !this.lifetime.signal.aborted) this.model.attach(index, files)
  }

  /** Ends the commands in the background that the CLI no longer runs. */
  private sweep() {
    if (!this.background.size) return
    const tasks = this.tasks()
    for (const [id, entry] of this.background) {
      const task = tasks.find(task => task.id === id)
      if (task?.state === 'running') entry.seen = true
      else if (entry.work.report && (task || entry.seen)) {
        this.background.delete(id)
        void this.tree?.finish(entry.work).then(files => this.attach(entry.index, files))
      }
    }
  }

  /** Takes a change that can also be from another session. */
  unsure(change: Unclear) {
    this.unclear = [...this.unclear, change].slice(-100)
    this.change()
  }

  get header() {
    const model = select(this.model.configOptions, 'model')
    const available = this.extra.modes ?? this.modes ?? select(this.model.configOptions, 'mode')?.choices
    const allowed = (!this.analysisOnly && this.spec?.allowedModes) || [this.spec?.mode]
    return {
      suggestion: this.status === 'idle' ? this.model.suggestion : undefined,
      steer: this.steerable && !!this.turn, model: model?.current, modelOption: model?.id, models: model?.choices,
      effort: select(this.model.configOptions, 'thought_level'),
      context: this.model.usage, commands: this.model.commands, version: this.spec?.version, ...this.extra,
      mode: this.model.mode, modes: available?.filter(m => allowed.includes(m.id))
    }
  }

  private observe(event: AgentEvent) {
    if (!this.lifetime.signal.aborted) this.spec?.observe?.(event, this.sink)
  }

  private classify(error: unknown, phase: 'open' | 'prompt') {
    this.observe({ type: 'error', phase, error })
    if (error instanceof RequestError && error.code === -32000) return 'auth'
    return this.spec?.classify?.(error, phase)
  }

  private checkMode(mode?: string) {
    if (!this.expectedMode || mode === undefined) return
    const transition = this.autoTransition
    if (mode === this.expectedMode) {
      if (transition?.settle) this.autoTransition = undefined
      else if (transition && mode === 'auto') transition.fallback = false
      return
    }
    if (transition && (mode === this.spec?.mode || this.spec?.autoModeFallback?.modes.includes(mode))) {
      transition.fallback = true
      transition.settle?.()
      return
    }
    // The CLI can still report the old mode until it applies the new one.
    if (this.changing?.mode === mode) return
    this.fail(l10n.t('The permission mode changed. Open a new session.'))
  }

  tasks() { return this.spec?.tasks?.() ?? [] }

  async list() {
    if (!this.canList || !this.ctx || this.status !== 'idle') return []
    const result = await this.ctx.request<ListSessionsResponse>('session/list', { cwd: this.cwd })
    const folder = await realFolder(this.cwd)
    return result.sessions.filter(s => (s.cwd === this.cwd || s.cwd === folder) && s.sessionId && s.sessionId.length <= 512)
  }

  async rename(id: string, title: string) {
    if (!this.canRename || !this.ctx || this.status !== 'idle' || this.lifetime.signal.aborted) return false
    await this.ctx.request('session/set_title', { sessionId: id, title })
    return true
  }

  async remove(id: string) {
    if (!this.canRemove || !this.ctx || this.status !== 'idle' || this.lifetime.signal.aborted || id === this.sessionId) return false
    await this.ctx.request('session/delete', { sessionId: id })
    return true
  }

  /** The CLI takes new settings also while it answers. */
  private get configurable() { return this.status === 'idle' || this.status === 'running' || (this.status === 'permission' && !!(this.turn ?? this.cliTurn)) }

  /** The setting that changes now. Check again after waiting for it, because another change can follow at once. */
  private unsettled() { return this.lifetime.signal.aborted ? undefined : this.changing?.done }

  async configure(change: { mode: string } | { id: string; value: string }, confirmMode?: (choice: Choice) => Promise<boolean>) {
    const { ctx, sessionId, lifetime: { signal } } = this
    for (let wait; (wait = this.unsettled());) await wait
    if (!this.configurable || !ctx || !sessionId || signal.aborted) return
    const header = this.header
    const mode = 'mode' in change ? header.modes?.find(m => m.id === change.mode && m.id !== header.mode) : undefined
    if ('mode' in change) {
      if (!mode) return
    } else {
      if (change.id === 'mode' || select(this.model.configOptions, 'mode')?.id === change.id) return
      const options = change.id === header.modelOption ? header.models :
        change.id === header.effort?.id ? header.effort.choices : undefined
      if (!options?.some(o => o.id === change.value)) return
    }
    if (this.status !== 'idle') {
      if (mode && needsModeApproval(mode.id)) {
        if (!await confirmMode?.(mode) || signal.aborted) return
        for (let wait; (wait = this.unsettled());) await wait
        if (!this.configurable || !this.header.modes?.some(m => m.id === mode.id)) return
      }
      if ((this.status as Status) !== 'idle') return this.configureLive(ctx, sessionId, change)
      // The turn ended while the user decided.
      confirmMode = () => Promise.resolve(true)
    }
    this.set('starting')
    try {
      if (mode && needsModeApproval(mode.id)) {
        if (!await confirmMode?.(mode) || signal.aborted || !this.header.modes?.some(m => m.id === mode.id)) return
      }
      this.timeout = setTimeout(() => this.fail(l10n.t('Timed out waiting for configuration confirmation.')), 45000)
      if (mode) await this.setMode(ctx, sessionId, mode.id)
      else if ('id' in change) {
        const spec = this.spec
        if (this.expectedMode === 'auto' && spec?.autoModeFallback &&
          change.id === header.modelOption && change.value !== header.model) {
          this.autoTransition = { fallback: false }
        }
        const result = await ctx.request<SetSessionConfigOptionResponse>('session/set_config_option',
          { sessionId, configId: change.id, value: change.value })
        this.model.configOptions = result.configOptions
        this.checkMode(select(result.configOptions, 'mode')?.current)
        const fallback = this.autoTransition?.fallback
        this.autoTransition = undefined
        if (fallback && spec && !signal.aborted) await this.manual(ctx, sessionId)
      }
    } catch (error) {
      if (!signal.aborted) {
        if (!('mode' in change) && change.id === header.effort?.id && error instanceof RequestError) {
          this.model.put({ kind: 'notice', id: this.model.nextId, text: l10n.t('The CLI could not change the effort level. The current level is unchanged.') })
        } else this.fail(l10n.t('Could not confirm the session configuration. Open a new session.'))
      }
    } finally {
      this.autoTransition = undefined
      clearTimeout(this.timeout)
      if (!signal.aborted) this.set(this.pending.size ? 'permission' : this.cliTurn ? 'running' : 'idle')
    }
  }

  /** Without Auto mode in the model, the adapter picks a mode that nobody chose, so go back to Manual. Prompts wait until it is confirmed. */
  private async manual(ctx: ClientContext, sessionId: string) {
    const { spec, lifetime: { signal } } = this
    if (!spec) return
    const reports = this.autoTransition = { fallback: true }
    const timeout = setTimeout(() => this.fail(l10n.t('Timed out waiting for configuration confirmation.')), 45000)
    this.expectedMode = spec.mode
    try {
      await ctx.request('session/set_mode', { sessionId, modeId: spec.mode })
      if (signal.aborted) return
      this.model.mode = spec.mode
      this.sink.put({ kind: 'notice', text: l10n.t('The model does not support Auto mode. Switched to Manual.') })
    } catch {
      if (!signal.aborted) this.fail(l10n.t('Could not confirm the session configuration. Open a new session.'))
    } finally {
      clearTimeout(timeout)
      if (this.autoTransition === reports) this.autoTransition = undefined
    }
  }

  private async setMode(ctx: ClientContext, sessionId: string, mode: string) {
    const { signal } = this.lifetime
    const transition = this.autoTransition = mode === 'auto' && this.spec?.autoModeFallback ? { fallback: false } : undefined
    this.expectedMode = mode
    try { await ctx.request('session/set_mode', { sessionId, modeId: mode }) }
    finally { this.autoTransition = undefined }
    if (signal.aborted) return
    if (transition?.fallback) await this.manual(ctx, sessionId)
    else this.model.mode = mode
  }

  /** Changes a setting without stopping the turn. A refusal keeps the old setting. */
  private async configureLive(ctx: ClientContext, sessionId: string, change: { mode: string } | { id: string; value: string }) {
    const { signal } = this.lifetime
    const before = this.expectedMode
    let done!: () => void
    this.changing = { mode: 'mode' in change ? before : undefined, done: new Promise(resolve => { done = resolve }) }
    const timeout = setTimeout(() => this.fail(l10n.t('Timed out waiting for configuration confirmation.')), 45000)
    const aborted = () => done()
    signal.addEventListener('abort', aborted, { once: true })
    try {
      if ('mode' in change) await this.setMode(ctx, sessionId, change.mode)
      else {
        const spec = this.spec
        // Keep Auto only if the new model supports it. Never fall back to a mode that the user did not choose.
        if (before === 'auto' && spec?.autoModeFallback && change.id === this.header.modelOption) this.autoTransition = { fallback: false }
        const result = await ctx.request<SetSessionConfigOptionResponse>('session/set_config_option', { sessionId, configId: change.id, value: change.value })
        if (signal.aborted) return
        this.model.configOptions = result.configOptions
        this.checkMode(select(result.configOptions, 'mode')?.current)
        const fallback = this.autoTransition?.fallback
        this.autoTransition = undefined
        if (fallback) await this.manual(ctx, sessionId)
      }
    } catch (error) {
      if (signal.aborted) return
      if (error instanceof RequestError) {
        this.expectedMode = before
        this.sink.put({ kind: 'notice', text: l10n.t('The CLI could not change this now. The current setting is unchanged.') })
      } else this.fail(l10n.t('Could not confirm the session configuration. Open a new session.'))
    } finally {
      clearTimeout(timeout)
      signal.removeEventListener('abort', aborted)
      this.autoTransition = undefined
      this.changing = undefined
      done()
      this.change()
    }
  }

  /** Applies the approved model and effort before the first prompt. A task never runs with another model. */
  async prepare({ model, effort }: TaskSettings) {
    if (model) {
      const { modelOption, models, model: current } = this.header
      const id = findChoice(models, model)?.id
      if (modelOption && id && id !== current) await this.configure({ id: modelOption, value: id })
      if (this.status !== 'idle') return
      if (!id || this.header.model !== id) return this.fail(l10n.t('This account cannot use the model {0}.', model))
    }
    if (effort) {
      // The levels depend on the model, so look them up after the model is set.
      const option = this.header.effort
      const id = findChoice(option?.choices, effort)?.id
      if (option && id) { if (id !== option.current) await this.configure({ id: option.id, value: id }) }
      else this.sink.put({ kind: 'notice', text: l10n.t('This model has no effort level {0}. The current level is unchanged.', effort) })
    }
  }

  start(launch: Promise<LaunchSpec | undefined>, load?: string, purpose?: SessionPurpose, fork?: ForkPoint) {
    this.sessionId = load
    this.mayHaveHistory = !!load && purpose !== 'restore-empty'
    this.task = this.run(launch, load, purpose, fork)
  }

  /** Restores the files that the agent edited since a message. Without `apply`, it only lists them. */
  async rewind(index: number, apply = false) {
    const message = this.model.marks.get(index)?.message
    if (!message || !this.sessionId) return
    const work = apply ? this.tree?.begin(this) : undefined
    try {
      const paths = await this.spec?.rewind?.(this.sessionId, message, this.cwd, apply)
      if (work) work.paths = paths?.map(path => viaFolder(this.cwd, resolvePath(this.cwd, path)))
      return paths
    } finally { if (work) void this.tree?.finish(work) }
  }

  private async initialMode(ctx: ClientContext, sessionId: string, spec: LaunchSpec, preferAuto: boolean) {
    const { signal } = this.lifetime
    const auto = preferAuto && spec.newConversationMode
    const advertised = () => {
      const config = select(this.model.configOptions, 'mode')
      return this.header.modes?.some(m => m.id === auto) && (!config || config.choices.some(m => m.id === auto))
    }
    // Even if the initial snapshot says Auto, require a successful set_mode.
    // A CLI may temporarily switch to Accept Edits while rejecting Auto.
    if (auto && advertised()) {
      this.expectedMode = auto
      this.autoTransition = { fallback: false }
      try {
        await ctx.request('session/set_mode', { sessionId, modeId: auto })
        if (signal.aborted) return
        if (!this.autoTransition.fallback && advertised()) {
          this.model.mode = auto
          return
        }
      } catch (error) {
        if (!(error instanceof RequestError) || error.code === -32000) throw error
      } finally {
        this.autoTransition = undefined
      }
    }
    if (signal.aborted) return
    this.expectedMode = spec.mode
    const configMode = select(this.model.configOptions, 'mode')?.current
    if (auto || spec.confirmMode || this.model.mode !== spec.mode || (configMode && configMode !== spec.mode)) {
      await ctx.request('session/set_mode', { sessionId, modeId: spec.mode })
      if (!signal.aborted) this.model.mode = spec.mode
    }
  }

  private async run(launch: Promise<LaunchSpec | undefined>, load: string | undefined, purpose?: SessionPurpose, fork?: ForkPoint) {
    const { signal } = this.lifetime
    let reopen = purpose === 'restore-empty' ? undefined : load
    let boundId = reopen
    try {
      // This can wait for an answer from the user.
      const spec = await launch
      if (signal.aborted) return
      this.timeout = setTimeout(() => this.fail(l10n.t('Timed out opening the session.')), 45000)
      if (!spec) return this.fail(l10n.t('Could not find the CLI in PATH.'))
      if (spec.notice) this.sink.put({ kind: 'notice', text: spec.notice })
      this.spec = spec
      await connect(spec, this.cwd, {
        trace: line => this.trace(line),
        exited: exit => {
          this.exit = exit
          this.log('The CLI ended · ' + [exit.error, exit.signal ?? exit.code ?? 'still running', exit.stderr].filter(v => v !== undefined && v !== '').join(' · '))
        },
        update: ({ sessionId, update }) => {
          if (signal.aborted || (boundId ? sessionId !== boundId : sessionId === load)) return
          if (update.sessionUpdate === 'current_mode_update') this.checkMode(update.currentModeId)
          if (update.sessionUpdate === 'config_option_update') {
            const mode = select(update.configOptions, 'mode')?.current
            this.checkMode(mode)
            if (!signal.aborted && mode !== undefined) this.model.mode = mode
          }
          if (signal.aborted) return
          // The mode change is temporary; publish only the confirmed outcome.
          if (this.autoTransition?.fallback && spec.autoModeFallback?.isNotice(update)) return
          const mapped = spec.mapUpdate?.(update)
          if (mapped !== null) this.model.update(mapped ?? update)
          if (update.sessionUpdate === 'tool_call' || update.sessionUpdate === 'tool_call_update') this.track(update)
          this.observe({ type: 'update', update })
          this.sweep()
          this.change()
        },
        permission: (p, s) => this.ask(p, s),
        tool: params => this.editor.tool(params),
        question: (p, s) => this.question(p, s),
        notification: (method, params) => {
          if (method === 'auth/status_update' && params && typeof params === 'object' &&
              'state' in params && params.state === 'unauthenticated') this.requireLogin()
          this.observe({ type: 'notification', method, params })
          this.sweep()
        }
      }, signal, async (ctx, mcp) => {
        const cursors = spec.cursors && !!this.team
        const init = await ctx.request('initialize', { protocolVersion: 1,
          clientCapabilities: { ...((spec.sessionNotices || cursors) && { session: { ...(spec.sessionNotices && { notices: {}, compaction: {} }),
            // Each suggestion costs a request, and a task has no input box to show it.
            ...(spec.sessionNotices && this.team && { promptSuggestions: {} }), ...(cursors && { cursors: {} }) } }), ...(spec.questions && { elicitation: { form: {} } }) } })
        if (init.protocolVersion !== 1 || (reopen && !init.agentCapabilities?.loadSession)) throw Error('ACP')
        this.extra.image = init.agentCapabilities?.promptCapabilities?.image === true
        const steering = init._meta?.steering
        this.steerable = !!steering && typeof steering === 'object' && 'supported' in steering && steering.supported === true
        this.canList = !!init.agentCapabilities?.sessionCapabilities?.list && !!init.agentCapabilities.loadSession
        this.canRename = !!init.agentCapabilities?.sessionCapabilities?.title
        this.canRemove = !!init.agentCapabilities?.sessionCapabilities?.delete
        const forks = !!this.team && !!init.agentCapabilities?.sessionCapabilities?.fork && !!init.agentCapabilities.loadSession
        this.model.can = { fork: forks && (spec.forkAfter ? 'reply' : cursors && 'cursor'),
          rewind: !!this.team && !!spec.rewind }
        this.observe({ type: 'initialize', result: init })
        if (signal.aborted) return
        const { team } = this
        const server = team && init.agentCapabilities?.mcpCapabilities?.acp === true
          ? proposals(mcp, ctx, {
            active: id => !signal.aborted && this.running && (!!this.turn || this.cliTurn) && this.sessionId === id,
            agents: () => team.agents(), propose: task => team.propose(task), read: id => team.read(id), problems: path => team.problems(path),
            openFiles: () => team.openFiles(), terminals: (filter, limit) => team.terminals(filter, limit),
            discovered: () => { if (!signal.aborted) { this.proposalTool = true; this.change() } }
          }) : undefined
        if (server) signal.addEventListener('abort', () => { void server.dispose() }, { once: true })
        const meta = this.browser && spec.browserMeta || spec.meta
        const params = { cwd: this.cwd, mcpServers: server ? [server.declaration] : [], _meta: meta }
        if (fork) {
          // Only a load shows the messages of the copy.
          reopen = boundId = (await ctx.request<ForkSessionResponse>('session/fork', { ...params, sessionId: fork.sessionId,
            ...(spec.forkAfter ? { _meta: { ...meta, ...spec.forkAfter(fork.at) } } : { cursorId: fork.at }) })).sessionId
          if (signal.aborted) return
        }
        let restored = reopen
        let result: LoadSessionResponse | NewSessionResponse | undefined
        if (reopen) {
          const before = this.model.items.length
          try {
            result = await ctx.request<LoadSessionResponse>('session/load', { ...params, sessionId: reopen })
          } catch (error) {
            // Older releases saved IDs even if the CLI never wrote a transcript.
            // Recover only this startup tab, only for an explicit missing session
            // and never after any history was replayed.
            if (signal.aborted || purpose !== 'restore-primary' || this.model.items.length !== before ||
                !(error instanceof RequestError) || error.code !== -32002 ||
                (error.data as { sessionId?: unknown } | undefined)?.sessionId !== reopen) throw error
            restored = undefined
            boundId = undefined
            this.model.configOptions = []
            this.model.mode = undefined
          }
          if (signal.aborted) return
          if (restored && result && 'sessionId' in result && result.sessionId !== restored) throw Error('session')
        }
        if (!restored) result = await ctx.request<NewSessionResponse>('session/new', params)
        const sessionId = restored ?? (result && 'sessionId' in result ? result.sessionId : undefined)
        if (typeof sessionId !== 'string' || !sessionId || sessionId.length > 512) throw Error('session')
        this.observe({ type: 'open', result: result ?? {}, cwd: this.cwd })
        boundId = sessionId
        this.sessionId = sessionId
        this.mayHaveHistory = !!restored
        this.model.configOptions = result?.configOptions ?? this.model.configOptions
        if (signal.aborted) return
        this.modes = result?.modes?.availableModes.map(({ id, name }) => ({ id, name }))
        this.model.mode = result?.modes?.currentModeId ?? this.model.mode
        // The CLI opens a conversation in its last mode. Keep Auto there, but never give it to one that had another mode.
        const last = select(this.model.configOptions, 'mode')?.current ?? this.model.mode
        const auto = restored ? purpose === 'restore-primary' && last === spec.newConversationMode :
          purpose === 'new-primary' || purpose === 'restore-empty'
        await this.initialMode(ctx, sessionId, spec, auto && !this.analysisOnly)
        if (signal.aborted) return
        if (reopen && !restored) this.sink.put({ kind: 'notice',
          text: l10n.t('The CLI could not find the previous session. Started a new session in this tab.') })
        this.ctx = ctx
        clearTimeout(this.timeout)
        this.model.finish()
        this.set('idle')
        if (this.cliTurn) this.set('running')
      })
      if (!signal.aborted) this.fail([l10n.t('Lost connection to the CLI.'), ended(this.exit)].filter(Boolean).join(' '))
    } catch (error) {
      if (signal.aborted) return
      this.log('Could not open the session · ' + reason(error))
      const kind = this.classify(error, 'open')
      if (signal.aborted) return
      if (kind === 'auth') return this.requireLogin()
      if (typeof kind === 'object') return this.fail(kind.message)
      if (kind === 'quota') {
        this.quota = true
        return this.fail(l10n.t('Usage limit reached. You can choose another account.'))
      }
      if (error instanceof LaunchError) return this.fail(error.message)
      this.fail(fork ? l10n.t('Could not fork the conversation here. The original is unchanged.') : load ? l10n.t('Could not restore the session. Open a new session.') :
        l10n.t('Could not open the session. Check the CLI, sign-in status, and permission mode.'))
    } finally {
      clearTimeout(this.timeout)
    }
  }

  private set(status: Status) {
    this.status = status
    if (status === 'idle' || status === 'failed') {
      this.settle(status === 'idle')
      this.rest(status === 'failed')
    }
    this.change()
  }

  /** `ended`: the CLI has ended too, and with it its commands in the background. */
  private rest(ended: boolean) {
    this.works.clear()
    if (ended) this.background.clear()
    this.tree?.leave(this, ended)
  }

  private working(active: boolean, failed = false) {
    if (this.lifetime.signal.aborted || this.cliTurn === active) return
    this.cliTurn = active
    if (this.turn) return
    if (active) {
      this.turnFailed = false
      this.turnStartedAt = Date.now()
      this.tree?.enter(this)
      if (this.status === 'idle') this.set('running')
      return
    }
    // This can also be the end of a turn of the user, which may have been stopped before.
    this.turnFailed ||= failed || this.status === 'stopping'
    if (!this.turnFailed) this.quota = false
    if (this.status === 'permission' && this.pending.size) {
      // Work in the background still waits for an answer.
      if (failed) this.returnQueued()
      this.turnEnded?.()
      return this.change()
    }
    if (this.status !== 'running' && this.status !== 'stopping') return
    const proceed = this.status === 'running' && !failed
    this.finish()
    if (!proceed) this.returnQueued()
    if (this.changing) {
      this.set('starting')
      const settle = async () => {
        for (let wait; (wait = this.unsettled());) await wait
        if (this.lifetime.signal.aborted || (this.status !== 'starting' && this.status !== 'stopping')) return
        this.set(this.pending.size ? 'permission' : this.cliTurn ? 'running' : 'idle')
        this.turnEnded?.()
        if (proceed) await this.release()
      }
      void settle()
      return
    }
    this.set('idle')
    this.turnEnded?.()
    if (proceed) void this.release()
  }

  /** Sends the first queued message, now that the session is free. The end of its turn sends the next one. */
  private async release() {
    if (!this.queue.length || this.status !== 'idle') return
    const next = this.queue.shift()!
    const before = this.model.items.length
    const turn = this.prompt(next.text, next.attachments)
    if (this.model.items[before]?.kind !== 'user') {
      this.queue.unshift(next)
      this.returnQueued()
    }
    await turn
  }

  /** A turn that did not end normally never sends the next message. */
  private returnQueued() {
    const queue = this.queue.splice(0)
    if (!queue.length) return
    const drafts = this.onDraft ? queue.flatMap(m => m.draft ?? []) : []
    // Each one goes in front of the text in the input box.
    for (const draft of [...drafts].reverse()) this.onDraft!(draft)
    if (!this.lifetime.signal.aborted) this.model.put({ kind: 'notice', id: this.model.nextId, text: drafts.length > 1
      ? l10n.t('The queued messages were not sent. They are back in the input box.') : drafts.length
        ? l10n.t('The queued message was not sent. It is back in the input box.') : l10n.t('Queued request canceled.') })
  }

  /** Takes a queued message back, or sends it into the running turn. */
  async unqueue(id: string, now = false) {
    const queued = this.queue.find(m => m.id === id)
    if (!queued || this.lifetime.signal.aborted) return
    this.queue = this.queue.filter(m => m !== queued)
    if (now) {
      if (!await this.interject(queued.text, queued.attachments, queued.draft) && queued.draft) this.onDraft?.(queued.draft)
    } else if (queued.draft) this.onDraft?.(queued.draft)
    else this.sink.put({ kind: 'notice', text: l10n.t('Queued request canceled.') })
    this.change()
  }

  private requireLogin() {
    if (this.lifetime.signal.aborted) return
    this.lifetime.abort()
    this.finish()
    this.returnQueued()
    this.model.put({ kind: 'auth', id: this.model.nextId, state: 'unauthenticated' })
    this.set('failed')
  }

  private fail(message: string) {
    this.lifetime.abort()
    this.finish()
    this.returnQueued()
    this.model.put({ kind: 'error', id: this.model.nextId, message, quota: this.quota, retryable: false })
    this.set('failed')
  }

  /** Someone must answer only while the agent works: in a turn, in one that the CLI started, or in the background. */
  private canAsk(sessionId: unknown, signal: AbortSignal) {
    if (sessionId !== this.sessionId || signal.aborted || this.lifetime.signal.aborted) return false
    if (this.turn) return !this.turn.signal.aborted
    // Changing a setting also uses the status `starting`.
    return (this.running || this.status === 'idle' || (this.status === 'starting' && !!this.ctx)) && (this.cliTurn || this.tasks().some(task => task.state === 'running'))
  }

  /** Shows a card and waits for its answer. `settle` returns nothing if the answer is not valid. */
  private open<T>(item: ChatItem, signal: AbortSignal, settle: (answer?: number | Answer[]) => { item: ChatItem; value: T } | undefined) {
    this.model.put(item)
    if (this.status !== 'starting') this.set('permission')
    return new Promise<T>(resolve => {
      const abort = () => this.pending.get(item.id)?.()
      signal.addEventListener('abort', abort, { once: true })
      this.pending.set(item.id, answer => {
        const done = settle(answer)
        if (!done) return
        signal.removeEventListener('abort', abort)
        this.pending.delete(item.id)
        this.model.put(done.item)
        resolve(done.value)
        if (this.pending.size || this.status !== 'permission') return
        if (this.turn || this.cliTurn) return this.set('running')
        this.set('idle')
        void this.release()
      })
    })
  }

  private async question(p: CreateElicitationRequest, signal: AbortSignal): Promise<CreateElicitationResponse> {
    const form = 'sessionId' in p && this.canAsk(p.sessionId, signal) ? readForm(p) : undefined
    if (!form) return { action: 'cancel' }
    this.model.finish()
    const item = { kind: 'question' as const, id: this.model.nextId, message: form.message,
      // The agents name the tool call of a question. Its other metadata can come from an MCP server.
      external: !('toolCallId' in p && p.toolCallId),
      fields: form.fields.map(({ title, description, type, options, required, integer }) => ({ title, description, type, options, required, integer })) }
    return this.open<CreateElicitationResponse>(item, signal, answer => {
      if (!Array.isArray(answer)) return { item: { ...item, state: 'skipped' }, value: { action: answer === undefined ? 'cancel' : 'decline' } }
      const result = formContent(form.fields, answer)
      return result && { item: { ...item, state: 'answered', answers: result.shown }, value: { action: 'accept', content: result.content } }
    })
  }

  /** Answers a question. Without answers, the user skips it and the agent goes on. */
  answer(id: string, answers?: Answer[]) {
    if (this.pending.keys().next().value !== id || this.model.items[Number(id)]?.kind !== 'question') return
    this.pending.get(id)?.(answers ?? 0)
  }

  private ask(p: RequestPermissionRequest, signal: AbortSignal): Promise<RequestPermissionResponse> {
    if (!this.canAsk(p.sessionId, signal) || !p.options.length || new Set(p.options.map(o => o.optionId)).size !== p.options.length) return Promise.resolve(cancelled)
    const allowed = this.spec?.allowedModes ?? [this.spec?.mode]
    const targets = new Map<string, string>()
    const options = p.options.filter(option => {
      if (option.kind === 'reject_once' || option.kind === 'reject_always') return true
      // A permission can lift the sandbox even when the tool label says "read".
      if (this.analysisOnly) return false
      const mode = this.spec?.permissionMode?.(p.toolCall, option)
      if (mode === undefined) return p.toolCall.kind !== 'switch_mode'
      // Elevation is an explicit setting change, never a side effect of a tool card.
      if (!mode || !allowed.includes(mode) || (needsModeApproval(mode) && !answersPlan(option.optionId))) return false
      targets.set(option.optionId, mode)
      return true
    })
    if (!options.length) return Promise.resolve(cancelled)
    this.model.finish()
    const tool = this.model.tool(p.toolCall.toolCallId)
    // The request can carry the exact change, for example the file that a Write replaces.
    if (tool !== undefined && p.toolCall.content?.some(c => c.type === 'diff')) this.model.update({ ...p.toolCall, sessionUpdate: 'tool_call_update' })
    const known = tool === undefined ? undefined : this.model.items[Number(tool)]
    const call = known?.kind === 'tool' ? known : undefined
    const toolKind = p.toolCall.kind ?? call?.toolKind
    const title = p.toolCall.title ?? p.toolCall.kind ?? l10n.t('Permission request')
    const input = toolInput(p.toolCall.rawInput)
    const plan = options.some(o => answersPlan(o.optionId)) ? input.plan ?? (tool === undefined ? undefined : this.model.plans.get(Number(tool))) : undefined
    if (plan) this.model.plans.set(Number(this.model.nextId), plan)
    const item = { kind: 'permission' as const, id: this.model.nextId, toolCallId: p.toolCall.toolCallId, tool, title, toolKind,
      ...(toolKind === 'execute' && { command: input.command ?? title, about: input.about ?? call?.about }),
      ...(plan && { plan: toolInput({ plan }).planTitle }),
      options: options.map(({ optionId, kind, name }) => ({ optionId, kind, name })) }
    this.inputs.set(item.id, { sent: p.toolCall.rawInput })
    const { toolCallId } = p.toolCall
    let work = this.works.get(toolCallId)
    if (work) this.tree?.wait(work)
    // The request can come before the call.
    else if (this.tree) this.works.set(toolCallId, work = this.tree.begin(this, 'waits'))
    return this.open<RequestPermissionResponse>(item, signal, index => {
      const selected = typeof index === 'number' ? item.options[index] : undefined
      if (index !== undefined && !selected) return
      const edited = selected?.kind === 'allow_once' && this.inputs.get(item.id)?.edited
      this.inputs.delete(item.id)
      if (work) this.tree?.resume(work)
      // The adapter can publish the new mode immediately upon receiving the reply.
      const target = selected && targets.get(selected.optionId)
      if (target) {
        this.expectedMode = target
        const { ctx, sessionId } = this
        if (target === 'auto' && this.spec?.autoModeFallback && ctx && sessionId) this.autoTransition = { fallback: false, settle: () => {
          let done!: () => void
          this.changing = { done: new Promise(resolve => { done = resolve }) }
          void this.manual(ctx, sessionId).finally(() => { this.changing = undefined; done(); this.change() })
        } }
      }
      return { item: { ...item, resolved: selected?.optionId ?? '' },
        // esbuild.mjs lets the Claude adapter read this.
        value: selected ? { outcome: { outcome: 'selected', optionId: selected.optionId }, ...(edited && { _meta: { 'chaomao/input': edited } }) } : cancelled }
    })
  }

  async choose(id: string, index: number, confirmAlways?: () => Promise<boolean>) {
    if (this.pending.keys().next().value !== id) return
    const item = this.model.items[Number(id)]
    if (item?.kind !== 'permission' || !item.options[index]) return
    if (item.options[index].kind === 'allow_always' && !answersPlan(item.options[index].optionId) && !await confirmAlways?.()) return
    this.pending.get(id)?.(index)
  }

  /** The changes that an open request asks for. */
  proposal(id: string) {
    const item = this.model.items[Number(id)]
    if (item?.kind !== 'permission' || !this.pending.has(id) || !item.options.some(o => o.kind === 'allow_once')) return
    const tool = item.tool === undefined ? undefined : this.model.items[Number(item.tool)]
    const diffs = tool?.kind === 'tool' ? tool.diffs?.flatMap(({ diffId }) => this.model.diffs.get(diffId) ?? []) : undefined
    const input = this.inputs.get(id)?.sent
    if (diffs?.length) return { diffs, all: !!input && typeof input === 'object' && 'replace_all' in input && input.replace_all === true }
  }

  /** Marks a request whose change the user edits. */
  reviewing(id: string, reviewing: boolean) {
    const item = this.model.items[Number(id)]
    if (item?.kind === 'permission' && !!item.reviewing !== reviewing) this.model.put({ ...item, reviewing })
  }

  /** Allows a change as the user has edited it. An agent that cannot take the new text finds it already saved by `save`. */
  async allowEdited(id: string, edits: FileEdit[], save: () => Promise<void>) {
    const item = this.model.items[Number(id)]
    if (this.pending.keys().next().value !== id || item?.kind !== 'permission') return false
    const input = this.inputs.get(id)
    const edited = edits.length === 1 && input && this.spec?.editInput?.(input.sent, edits[0])
    if (edited) {
      input.edited = edited
      this.pending.get(id)?.(item.options.findIndex(o => o.kind === 'allow_once'))
      return true
    }
    if (!item.options.some(o => o.kind === 'reject_once')) return false
    // No command must get the credit for these changes.
    const work = this.tree?.begin(this)
    if (work) work.paths = edits.map(({ path }) => resolvePath(this.cwd, path))
    try { await save() } finally { if (work) void this.tree?.finish(work) }
    const step = this.model.nextId
    this.model.put({ kind: 'tool', id: step, toolKind: 'edit', title: l10n.t('Edited by you'), status: 'completed', locations: [] })
    this.model.attach(Number(step), edits.map(({ path, before, after }) => ({ path, oldText: before, newText: after })))
    const patch = edits.map(({ path, before, after }) => createTwoFilesPatch(path, path, before, after, '', '', { context: 2 })).join('\n')
    await this.redirect(id, l10n.t('I changed your edit and saved my version. Do not make your edit again. Read the files before you change them again: {0}',
      edits.map(({ path }) => path).join(', ')) + (patch.length <= 8000 ? '\n\n```diff\n' + patch + '\n```' : ''))
    return true
  }

  /** Declines a request and tells the agent what to do instead. */
  redirect(id: string, text: string) {
    const task = this.decline(id, text)
    const done = this.redirecting = task.then(({ turn }) => turn).finally(() => { if (this.redirecting === done) this.redirecting = undefined })
    return task.then(({ sent }) => sent)
  }

  private async decline(id: string, text: string): Promise<{ sent: boolean; turn?: Promise<void> }> {
    const item = this.model.items[Number(id)]
    if (this.pending.keys().next().value !== id || item?.kind !== 'permission') return { sent: false }
    const index = item.options.findIndex(o => o.kind === 'reject_once')
    if (index < 0) return { sent: false }
    // A declined plan ends the turn, and so does Codex's answer `cancel`. After any other refusal, the agent goes on and can read the message.
    const ends = item.plan !== undefined || item.options[index].optionId === 'cancel'
    this.pending.get(id)?.(index)
    const { signal } = this.lifetime
    for (let wait = ends ? 10_000 : 400; wait > 0 && this.status !== 'idle' && !signal.aborted; wait -= 50) await sleep(50)
    if (!signal.aborted && this.status === 'idle') {
      const before = this.model.items.length
      const turn = this.prompt(text)
      if (this.model.items[before]?.kind === 'user') return { sent: true, turn }
    } else if (!signal.aborted && await this.interject(text, undefined, { text })) return { sent: true }
    this.onDraft?.({ text })
    return { sent: false }
  }

  /** With `keep`, requests from the background stay open. */
  private finish(keep = false) {
    clearTimeout(this.timeout)
    this.turn?.abort()
    this.turn = undefined
    if (!keep) {
      // The caller sets the next status.
      if (this.status === 'permission') this.status = 'running'
      for (const resolve of this.pending.values()) resolve()
    }
    this.model.finish()
  }

  enqueue(text: string, attachments?: PromptAttachments, draft?: Draft) {
    if (!this.running || this.queue.length >= queueLimit || (this.status === 'permission' && !this.turn && !this.cliTurn)) return false
    this.queue.push({ id: randomUUID(), text, attachments, draft })
    this.change()
    return true
  }

  /** Adds a message to the running turn. The CLI reads it before its next step. If that is not possible, the message waits. */
  async interject(text: string, attachments?: PromptAttachments, draft?: Draft): Promise<boolean> {
    const { ctx, sessionId, turn, lifetime: { signal } } = this
    // A command needs a turn of its own.
    if (this.steerable && ctx && sessionId && turn && !turn.signal.aborted && this.status === 'running' && !text.startsWith('/')) {
      const outcome = await ctx.request<{ outcome?: string }>('_session/steering', {
        sessionId, prompt: [{ type: 'text', text }, ...attachments?.blocks ?? []], _meta: { steering: { idleBehavior: 'promptRequired' } }
      }).then(result => result.outcome, () => undefined)
      if (signal.aborted) return outcome === 'injected'
      // After a stop, a failure or a limit, the message goes back to the user instead of starting a new turn.
      if (outcome !== 'injected' && turn.signal.aborted && (this.turn === turn || this.turnFailed)) return false
      if (outcome === 'injected') {
        this.model.begin(text, attachments?.labels)
        this.change()
        return true
      }
    }
    return this.enqueue(text, attachments, draft) || this.send(text, attachments)
  }

  /** Starts a turn, and says whether it began. */
  send(text: string, attachments?: PromptAttachments) {
    const before = this.model.items.length
    void this.prompt(text, attachments)
    return this.model.items[before]?.kind === 'user'
  }

  async prompt(text: string, attachments?: PromptAttachments): Promise<void> {
    if (!this.canPrompt() || this.status !== 'idle' || !this.ctx || !this.sessionId || this.lifetime.signal.aborted) return
    if (!this.spec || this.model.mode !== this.expectedMode) {
      this.fail(l10n.t('The permission mode changed. Open a new session.'))
      return
    }
    this.quota = false
    this.turnFailed = false
    this.turnStartedAt = Date.now()
    this.mayHaveHistory = true
    this.tree?.enter(this)
    this.model.begin(text, attachments?.labels)
    this.unnamed = true
    this.observe({ type: 'prompt' })
    this.turn = new AbortController()
    this.set('running')
    let ended = false, proceed = false, again = false
    this.again = false
    try {
      const response = await this.ctx.request('session/prompt', {
        sessionId: this.sessionId, prompt: [{ type: 'text', text }, ...attachments?.blocks ?? []]
      })
      this.observe({ type: 'turn', result: response })
      if (this.lifetime.signal.aborted) return
      this.turnFailed ||= response.stopReason !== 'end_turn' || this.quota || this.turn.signal.aborted
      ended = response.stopReason === 'end_turn' && !this.turn.signal.aborted
      proceed = ended && !this.turnFailed
      again = this.again && response.stopReason === 'cancelled'
      if (response.stopReason === 'cancelled') this.model.put({
        id: this.model.nextId, kind: 'notice', text: l10n.t('Turn canceled.')
      })
    } catch (error) {
      if (this.lifetime.signal.aborted) return
      this.log('The turn failed · ' + reason(error))
      const kind = this.classify(error, 'prompt')
      if (this.lifetime.signal.aborted) return
      if (kind === 'auth') return this.requireLogin()
      if (typeof kind === 'object') return this.fail(kind.message)
      this.turnFailed = true
      this.quota ||= kind === 'quota'
      const quota = this.quota
      this.model.put({ kind: 'error', id: this.model.nextId, retryable: true, quota, message: quota
        ? l10n.t('Usage limit reached. You can choose another account.') : l10n.t('The CLI did not complete the turn. Try again.') })
    } finally {
      // A normal end cannot leave the turn's own requests open, so the rest belongs to work in the background.
      const open = ended && this.pending.size > 0
      this.finish(open)
      // A CLI process that died never reports the end of its work. A turn that it starts later sets this again.
      if (!ended) this.cliTurn = false
      for (let wait; (wait = this.unsettled());) await wait
      if (!proceed && !again) this.returnQueued()
      if (!this.lifetime.signal.aborted) this.set(this.pending.size ? 'permission' : this.cliTurn ? 'running' : 'idle')
      if (!again) this.turnEnded?.()
    }
    if (again) {
      await this.prompt(l10n.t('Continue where you left off.'))
      // Something else can have taken the place of this turn.
      if (this.status === 'idle') this.returnQueued()
      return
    }
    // A queued prompt waits for a turn that the CLI already started.
    if (proceed) await this.release()
  }

  /** Stops a turn that gets no answer, and asks the agent to go on. Queued messages keep waiting. */
  async nudge() {
    if (!this.turn || this.turn.signal.aborted || this.status !== 'running') return
    this.again = true
    await this.cancel()
  }

  async cancel() {
    if (!this.turn && !this.cliTurn) {
      const setting = this.changing
      if (setting) {
        // The turn has ended, and only a setting still waits for its answer.
        this.set('stopping')
        const timeout = setTimeout(() => this.fail(l10n.t('Could not confirm the session configuration. Open a new session.')), 5000)
        return void setting.done.finally(() => clearTimeout(timeout))
      }
      if (this.status !== 'permission') return
      this.returnQueued()
      for (const resolve of this.pending.values()) resolve()
      return
    }
    if (this.turn ? this.turn.signal.aborted : !this.running) return
    if (!this.ctx || !this.sessionId) return
    this.set('stopping')
    this.turn?.abort()
    for (const resolve of this.pending.values()) resolve()
    this.timeout = setTimeout(() => this.fail(l10n.t('The CLI did not respond to cancellation.')), 5000)
    await this.ctx.notify('session/cancel', { sessionId: this.sessionId }).catch(() => {})
  }

  async dispose() {
    this.settle(false)
    if (this.turn) {
      let timer: NodeJS.Timeout | undefined
      await Promise.race([this.cancel(), new Promise<void>(resolve => { timer = setTimeout(resolve, 200) })])
      clearTimeout(timer)
    }
    this.lifetime.abort()
    this.finish()
    this.rest(true)
    this.returnQueued()
    await this.task
  }
}
