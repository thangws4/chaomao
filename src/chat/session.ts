import type { ClientContext, ContentBlock, ListSessionsResponse, SessionConfigOption, SetSessionConfigOptionResponse, LoadSessionResponse, NewSessionResponse, RequestPermissionRequest, RequestPermissionResponse } from '@agentclientprotocol/sdk/unstable'
import { RequestError } from '@agentclientprotocol/sdk/unstable'
import { l10n } from 'vscode'
import { connect } from './acpClient'
import { LaunchError, type AgentEvent, type AgentSink, type LaunchSpec } from './agents'
import { Transcript, type AttachmentLabel } from './model'
import type { Choice, Header, Status, TabUsage } from './protocol'

const cancelled = { outcome: { outcome: 'cancelled' } } as const

export interface PromptAttachments { blocks: ContentBlock[]; labels: AttachmentLabel[] }

function select(options: SessionConfigOption[], category: string) {
  const option = options.find(o => (o.category ?? o.id) === category)
  if (option?.type !== 'select') return
  const choices = option.options.flatMap(o => 'options' in o ? o.options : [o])
    .map(({ name, value }) => ({ name, id: value }))
  return { choices, id: option.id, current: option.currentValue }
}

export class Session {
  readonly model: Transcript
  readonly lifetime = new AbortController()
  status: Status = 'starting'
  sessionId?: string
  private ctx?: ClientContext
  private spec?: LaunchSpec
  private turn?: AbortController
  private queued?: { text: string; attachments?: PromptAttachments }
  private expectedMode?: string
  private modes?: Choice[]
  private canList = false
  private readonly extra: Partial<Header> = {}
  private readonly keys = new Map<string, string>()
  private readonly sink: AgentSink = {
    put: (item, key) => {
      this.model.finish()
      const id = (key && this.keys.get(key)) || this.model.nextId
      if (key) this.keys.set(key, id)
      this.model.put({ ...item, id })
    },
    header: value => {
      if (value.mode !== undefined) {
        this.checkMode(value.mode)
        this.model.mode = value.mode
      }
      Object.assign(this.extra, value)
      this.change()
    },
    usage: value => { this.onUsage(value); this.change() },
    login: () => this.requireLogin(),
    fail: message => this.fail(message)
  }
  get running() { return this.status === 'running' || this.status === 'permission' }
  get hasQueuedPrompt() { return this.queued !== undefined }
  private readonly pending = new Map<string, (index?: number) => void>()
  private task?: Promise<void>
  private timeout?: NodeJS.Timeout

  constructor(readonly cwd: string, private readonly change: (index?: number) => void,
    private readonly trace: (line: string) => void, private readonly onUsage: (value: TabUsage) => void = () => {},
    private readonly turnEnded?: () => void) {
    this.model = new Transcript(change)
  }

  get header() {
    const model = select(this.model.configOptions, 'model')
    const available = this.extra.modes ?? this.modes ?? select(this.model.configOptions, 'mode')?.choices
    const allowed = this.spec?.allowedModes ?? [this.spec?.mode]
    return {
      model: model?.current, modelOption: model?.id, models: model?.choices,
      context: this.model.usage, commands: this.model.commands, ...this.extra,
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
    if (this.expectedMode && mode !== undefined && mode !== this.expectedMode) {
      this.fail(l10n.t('Chế độ quyền đã thay đổi. Hãy mở phiên mới.'))
    }
  }

  async list() {
    if (!this.canList || !this.ctx || this.status !== 'idle') return []
    const result = await this.ctx.request<ListSessionsResponse>('session/list', { cwd: this.cwd })
    return result.sessions.filter(s => s.cwd === this.cwd && s.sessionId && s.sessionId.length <= 512)
  }

  async configure(change: { mode: string } | { id: string; value: string }) {
    if (this.status !== 'idle' || !this.ctx || !this.sessionId || this.lifetime.signal.aborted) return
    const sessionId = this.sessionId
    const header = this.header
    this.timeout = setTimeout(() => this.fail(l10n.t('Quá thời gian xác nhận cấu hình.')), 45000)
    try {
      if ('mode' in change) {
        if (!header.modes?.some(m => m.id === change.mode)) return
        this.set('starting')
        this.expectedMode = change.mode
        await this.ctx.request('session/set_mode', { sessionId, modeId: change.mode })
        this.model.mode = change.mode
      } else {
        if (change.id !== header.modelOption || change.id === 'mode' ||
            !header.models?.some(m => m.id === change.value)) return
        this.set('starting')
        const result = await this.ctx.request<SetSessionConfigOptionResponse>('session/set_config_option',
          { sessionId, configId: change.id, value: change.value })
        this.model.configOptions = result.configOptions
        this.checkMode(select(result.configOptions, 'mode')?.current)
      }
      if (!this.lifetime.signal.aborted) this.set('idle')
    } catch {
      if (!this.lifetime.signal.aborted) this.fail(l10n.t('Không xác nhận được cấu hình phiên. Hãy mở phiên mới.'))
    } finally { clearTimeout(this.timeout) }
  }

  start(launch: Promise<LaunchSpec | undefined>, load?: string) {
    this.task = this.run(launch, load)
  }

  private async run(launch: Promise<LaunchSpec | undefined>, load?: string) {
    const { signal } = this.lifetime
    this.timeout = setTimeout(() => this.fail(l10n.t('Quá thời gian mở phiên.')), 45000)
    try {
      const spec = await launch
      if (signal.aborted) return
      if (!spec) return this.fail(l10n.t('Không tìm thấy CLI trong PATH.'))
      if (spec.notice) this.sink.put({ kind: 'notice', text: spec.notice })
      this.spec = spec
      this.sessionId = load
      await connect(spec, this.cwd, {
        trace: this.trace,
        update: ({ sessionId, update }) => {
          if (signal.aborted || (this.sessionId && sessionId !== this.sessionId)) return
          if (update.sessionUpdate === 'current_mode_update') this.checkMode(update.currentModeId)
          if (update.sessionUpdate === 'config_option_update') {
            const mode = select(update.configOptions, 'mode')?.current
            this.checkMode(mode)
            if (!signal.aborted && mode !== undefined) this.model.mode = mode
          }
          if (signal.aborted) return
          const mapped = spec.mapUpdate?.(update)
          if (mapped !== null) this.model.update(mapped ?? update)
          this.observe({ type: 'update', update })
          this.change()
        },
        permission: (p, s) => this.ask(p, s),
        notification: (method, params) => {
          if (method === 'auth/status_update' && params && typeof params === 'object' &&
              'state' in params && params.state === 'unauthenticated') this.requireLogin()
          this.observe({ type: 'notification', method, params })
        }
      }, signal, async ctx => {
        const init = await ctx.request('initialize', { protocolVersion: 1,
          clientCapabilities: {} })
        if (init.protocolVersion !== 1 || (load && !init.agentCapabilities?.loadSession)) throw Error('ACP')
        this.extra.image = init.agentCapabilities?.promptCapabilities?.image === true
        this.canList = !!init.agentCapabilities?.sessionCapabilities?.list && !!init.agentCapabilities.loadSession
        this.observe({ type: 'initialize', result: init })
        if (signal.aborted) return
        const params = { cwd: this.cwd, mcpServers: [], _meta: spec.meta }
        const result = load ? await ctx.request<LoadSessionResponse>('session/load', { ...params, sessionId: load })
          : await ctx.request<NewSessionResponse>('session/new', params)
        const sessionId = load ?? (result && 'sessionId' in result ? result.sessionId : undefined)
        if (typeof sessionId !== 'string' || !sessionId || sessionId.length > 512) throw Error('session')
        this.observe({ type: 'open', result: result ?? {} })
        this.sessionId = sessionId
        this.model.configOptions = result?.configOptions ?? this.model.configOptions
        if (signal.aborted) return
        this.modes = result?.modes?.availableModes.map(({ id, name }) => ({ id, name }))
        this.expectedMode = spec.mode
        this.model.mode = result?.modes?.currentModeId ?? this.model.mode
        const configMode = select(this.model.configOptions, 'mode')?.current
        if (spec.confirmMode || this.model.mode !== spec.mode || (configMode && configMode !== spec.mode)) {
          await ctx.request('session/set_mode', { sessionId, modeId: spec.mode })
          this.model.mode = spec.mode
        }
        if (signal.aborted) return
        this.ctx = ctx
        clearTimeout(this.timeout)
        this.model.finish()
        this.set('idle')
      })
      if (!signal.aborted) this.fail(l10n.t('Mất kết nối với CLI.'))
    } catch (error) {
      if (signal.aborted) return
      const reason = this.classify(error, 'open')
      if (signal.aborted) return
      if (reason === 'auth') return this.requireLogin()
      if (typeof reason === 'object') return this.fail(reason.message)
      if (reason === 'quota') return this.fail(l10n.t('Đã đạt hạn mức. Mở phiên mới bằng tài khoản khác.'))
      if (error instanceof LaunchError) return this.fail(error.message)
      this.fail(load ? l10n.t('Không thể khôi phục phiên. Hãy mở phiên mới.') :
        l10n.t('Không mở được phiên. Kiểm tra CLI, đăng nhập và chế độ quyền.'))
    } finally {
      clearTimeout(this.timeout)
    }
  }

  private set(status: Status) {
    this.status = status
    this.change()
  }

  private requireLogin() {
    if (this.lifetime.signal.aborted) return
    this.lifetime.abort()
    this.finish()
    this.model.put({ kind: 'auth', id: this.model.nextId, state: 'unauthenticated' })
    this.set('failed')
  }

  private fail(message: string) {
    this.lifetime.abort()
    this.finish()
    this.model.put({ kind: 'error', id: this.model.nextId, message, retryable: false })
    this.set('failed')
  }

  private ask(p: RequestPermissionRequest, signal: AbortSignal): Promise<RequestPermissionResponse> {
    if (!this.turn || this.turn.signal.aborted || p.sessionId !== this.sessionId || signal.aborted ||
      !p.options.length || new Set(p.options.map(o => o.optionId)).size !== p.options.length) return Promise.resolve(cancelled)
    const allowed = this.spec?.allowedModes ?? [this.spec?.mode]
    const targets = new Map<string, string>()
    const options = p.options.filter(option => {
      if (option.kind === 'reject_once' || option.kind === 'reject_always') return true
      const mode = this.spec?.permissionMode?.(p.toolCall, option)
      if (mode === undefined) return p.toolCall.kind !== 'switch_mode'
      if (!mode || !allowed.includes(mode)) return false
      targets.set(option.optionId, mode)
      return true
    })
    if (!options.length) return Promise.resolve(cancelled)
    this.model.finish()
    const id = this.model.nextId
    const item = { kind: 'permission' as const, id, toolCallId: p.toolCall.toolCallId,
      title: p.toolCall.title ?? p.toolCall.kind ?? l10n.t('Yêu cầu quyền'),
      options: options.map(({ optionId, kind, name }) => ({ optionId, kind, name })) }
    this.model.put(item)
    this.set('permission')
    return new Promise(resolve => {
      const abort = () => this.pending.get(id)?.()
      signal.addEventListener('abort', abort, { once: true })
      this.pending.set(id, index => {
        const selected = index === undefined ? undefined : item.options[index]
        if (index !== undefined && !selected) return
        signal.removeEventListener('abort', abort)
        this.pending.delete(id)
        // The adapter can publish the new mode immediately upon receiving the reply.
        const target = selected && targets.get(selected.optionId)
        if (target) this.expectedMode = target
        this.model.put({ ...item, resolved: selected?.optionId ?? '' })
        resolve(selected ? { outcome: { outcome: 'selected', optionId: selected.optionId } } : cancelled)
        if (!this.pending.size && this.status === 'permission') this.set('running')
      })
    })
  }

  async choose(id: string, index: number, confirmAlways?: () => Promise<boolean>) {
    if (this.pending.keys().next().value !== id) return
    const item = this.model.items[Number(id)]
    if (item?.kind !== 'permission' || !item.options[index]) return
    if (item.options[index].kind === 'allow_always' && !await confirmAlways?.()) return
    this.pending.get(id)?.(index)
  }

  private finish() {
    clearTimeout(this.timeout)
    this.turn?.abort()
    this.turn = undefined
    for (const resolve of this.pending.values()) resolve()
    this.model.finish()
  }

  enqueue(text: string, attachments?: PromptAttachments) {
    if (this.status !== 'running' || this.hasQueuedPrompt) return
    this.queued = { text, attachments }
    this.change()
  }

  async prompt(text: string, attachments?: PromptAttachments): Promise<void> {
    if (this.status !== 'idle' || !this.ctx || !this.sessionId || this.lifetime.signal.aborted) return
    if (!this.spec || this.model.mode !== this.expectedMode) {
      this.fail(l10n.t('Chế độ quyền đã thay đổi. Hãy mở phiên mới.'))
      return
    }
    this.model.begin(text, attachments?.labels)
    this.turn = new AbortController()
    this.set('running')
    let next: typeof this.queued
    try {
      const response = await this.ctx.request('session/prompt', {
        sessionId: this.sessionId, prompt: [{ type: 'text', text }, ...attachments?.blocks ?? []]
      })
      this.observe({ type: 'turn', result: response })
      if (this.lifetime.signal.aborted) return
      if (response.stopReason === 'end_turn' && !this.lifetime.signal.aborted && !this.turn.signal.aborted) next = this.queued
      if (response.stopReason === 'cancelled') this.model.put({
        id: this.model.nextId, kind: 'notice', text: l10n.t('Lượt đã bị hủy.')
      })
    } catch (error) {
      if (this.lifetime.signal.aborted) return
      const reason = this.classify(error, 'prompt')
      if (this.lifetime.signal.aborted) return
      if (reason === 'auth') return this.requireLogin()
      if (typeof reason === 'object') return this.fail(reason.message)
      const quota = reason === 'quota'
      this.model.put({ kind: 'error', id: this.model.nextId, retryable: true, message: quota
        ? l10n.t('Đã đạt hạn mức. Mở phiên mới bằng tài khoản khác.') : l10n.t('CLI không hoàn thành lượt. Hãy thử lại.') })
    } finally {
      this.finish()
      if (this.queued && !next && !this.lifetime.signal.aborted) {
        this.model.put({ kind: 'notice', id: this.model.nextId, text: l10n.t('Đã hủy yêu cầu đang chờ gửi.') })
      }
      this.queued = undefined
      if (!this.lifetime.signal.aborted) this.set('idle')
      this.turnEnded?.()
    }
    if (next) await this.prompt(next.text, next.attachments)
  }

  async cancel() {
    if (!this.turn || this.turn.signal.aborted || !this.ctx || !this.sessionId) return
    this.set('stopping')
    this.turn.abort()
    for (const resolve of this.pending.values()) resolve()
    this.timeout = setTimeout(() => this.fail(l10n.t('CLI không phản hồi khi dừng.')), 5000)
    await this.ctx.notify('session/cancel', { sessionId: this.sessionId }).catch(() => {})
  }

  async dispose() {
    if (this.turn) {
      let timer: NodeJS.Timeout | undefined
      await Promise.race([this.cancel(), new Promise<void>(resolve => { timer = setTimeout(resolve, 200) })])
      clearTimeout(timer)
    }
    this.lifetime.abort()
    this.finish()
    await this.task
  }
}
