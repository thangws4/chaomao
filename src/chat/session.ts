import type { ClientContext, LoadSessionResponse, NewSessionResponse, RequestPermissionRequest, RequestPermissionResponse } from '@agentclientprotocol/sdk/unstable'
import { RequestError } from '@agentclientprotocol/sdk/unstable'
import { l10n } from 'vscode'
import { connect } from './acpClient'
import { MissingNode, OutdatedClaude, type LaunchSpec } from './agents'
import { Transcript } from './model'
import type { Status } from './protocol'

const cancelled = { outcome: { outcome: 'cancelled' } } as const

export class Session {
  readonly model: Transcript
  readonly lifetime = new AbortController()
  status: Status = 'starting'
  sessionId?: string
  private ctx?: ClientContext
  private spec?: LaunchSpec
  private turn?: AbortController
  private queued?: string
  get hasQueuedPrompt() { return this.queued !== undefined }
  private readonly pending = new Map<string, (index?: number) => void>()
  private task?: Promise<void>
  private timeout?: NodeJS.Timeout

  constructor(readonly cwd: string, private readonly change: (index?: number) => void,
    private readonly trace: (line: string) => void) {
    this.model = new Transcript(change)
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
      if (spec.untestedCodex) this.model.put({ kind: 'notice', id: this.model.nextId,
        text: l10n.t('Bản Codex này khác bản 0.179.0 đã kiểm thử với adapter.') })
      this.spec = spec
      this.sessionId = load
      await connect(spec, this.cwd, {
        trace: this.trace,
        update: ({ sessionId, update }) => {
          if (signal.aborted || (this.sessionId && sessionId !== this.sessionId)) return
          this.model.update(update)
          if (update.sessionUpdate === 'current_mode_update' && this.ctx && this.model.mode !== spec.mode) {
            this.fail(l10n.t('Chế độ quyền đã thay đổi. Hãy mở phiên mới.'))
          }
          spec.observe?.({ type: 'update', update })
        },
        permission: (p, s) => this.ask(p, s),
        notification: (method, params) => {
          if (method === 'auth/status_update' && params && typeof params === 'object' &&
              'state' in params && params.state === 'unauthenticated') this.requireLogin()
          spec.observe?.({ type: 'notification', method, params })
        }
      }, signal, async ctx => {
        const init = await ctx.request('initialize', { protocolVersion: 1,
          clientCapabilities: {} })
        if (init.protocolVersion !== 1 || (load && !init.agentCapabilities?.loadSession)) throw Error('ACP')
        spec.observe?.({ type: 'initialize', result: init })
        const params = { cwd: this.cwd, mcpServers: [], _meta: spec.meta }
        const result = load ? await ctx.request<LoadSessionResponse>('session/load', { ...params, sessionId: load })
          : await ctx.request<NewSessionResponse>('session/new', params)
        const sessionId = load ?? (result && 'sessionId' in result ? result.sessionId : undefined)
        if (typeof sessionId !== 'string' || !sessionId || sessionId.length > 512) throw Error('session')
        spec.observe?.({ type: 'open', result: result ?? {} })
        this.sessionId = sessionId
        this.model.configOptions = result?.configOptions ?? this.model.configOptions
        this.model.mode = result?.modes?.currentModeId ?? this.model.mode
        if (this.model.mode !== spec.mode) {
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
      if (error instanceof RequestError && error.code === -32000) return this.requireLogin()
      if (error instanceof MissingNode) return this.fail(l10n.t('Codex cài bằng npm cần node trong PATH của VS Code.'))
      if (error instanceof OutdatedClaude) return this.fail(l10n.t('Hãy cập nhật Claude Code lên 2.1.327 hoặc mới hơn.'))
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
    this.model.finish()
    const id = this.model.nextId
    const item = { kind: 'permission' as const, id, toolCallId: p.toolCall.toolCallId,
      title: p.toolCall.title ?? p.toolCall.kind ?? l10n.t('Yêu cầu quyền'),
      options: p.options.map(({ optionId, kind, name }) => ({ optionId, kind, name })) }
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

  enqueue(text: string) {
    if (this.status !== 'running' || this.hasQueuedPrompt) return
    this.queued = text
    this.change()
  }

  async prompt(text: string): Promise<void> {
    if (this.status !== 'idle' || !this.ctx || !this.sessionId || this.lifetime.signal.aborted) return
    if (!this.spec || this.model.mode !== this.spec.mode) {
      this.fail(l10n.t('Chế độ quyền đã thay đổi. Hãy mở phiên mới.'))
      return
    }
    this.model.begin(text)
    this.turn = new AbortController()
    this.set('running')
    let next: string | undefined
    try {
      const response = await this.ctx.request('session/prompt', {
        sessionId: this.sessionId, prompt: [{ type: 'text', text }]
      })
      this.spec.observe?.({ type: 'turn', result: response })
      if (response.stopReason === 'end_turn' && !this.lifetime.signal.aborted && !this.turn.signal.aborted) next = this.queued
      if (response.stopReason === 'cancelled') this.model.put({
        id: this.model.nextId, kind: 'notice', text: l10n.t('Lượt đã bị hủy.')
      })
    } catch (error) {
      if (this.lifetime.signal.aborted) return
      if (error instanceof RequestError && error.code === -32000) return this.requireLogin()
      const quota = error instanceof Error && /quota|rate.limit|429/i.test(error.message)
      this.model.put({ kind: 'error', id: this.model.nextId, retryable: true, message: quota
        ? l10n.t('Đã đạt hạn mức. Mở phiên mới bằng tài khoản khác.') : l10n.t('CLI không hoàn thành lượt. Hãy thử lại.') })
    } finally {
      this.finish()
      if (this.queued && !next && !this.lifetime.signal.aborted) {
        this.model.put({ kind: 'notice', id: this.model.nextId, text: l10n.t('Đã hủy yêu cầu đang chờ gửi.') })
      }
      this.queued = undefined
      if (!this.lifetime.signal.aborted) this.set('idle')
    }
    if (next) await this.prompt(next)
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
