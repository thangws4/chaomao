import type { SessionUpdate } from '@agentclientprotocol/sdk/unstable'
import type { AgentSink, Work } from '../../agents'
import { record } from '../common'
import { agentCommand, withScripts } from '../../agentCommand'

// The adapter forwards only these CLI messages, unchanged.
export const turnMessages = [
  { type: 'result' }, { type: 'command_lifecycle' },
  ...['session_state_changed', 'init', 'background_tasks_changed', 'task_started', 'task_progress', 'task_updated', 'task_notification']
    .map(subtype => ({ type: 'system', subtype }))
]
const kept = 40

// Claude Code starts turns without a prompt, for example when a background
// command ends. ACP v1 has no update for that. The adapter reports these turns
// only to JetBrains AIR, and that client type also removes the tool names that
// permissionMode checks.
export class ClaudeTurns {
  /** The folder of the session, for the scripts that a command names. */
  cwd = ''
  private running = false
  private readonly work = new Map<string, Work>()
  private listed = new Set<string>()
  /** Agent and shell calls whose task is not known yet. */
  private readonly calls = new Map<string, { command?: string; full?: string; prompt?: string; startedAt: number }>()

  tasks() { return [...this.work.values()] }

  update(u: SessionUpdate) {
    if (u.sessionUpdate !== 'tool_call' && u.sessionUpdate !== 'tool_call_update') return
    const id = u.toolCallId
    if (record(u.rawInput) && typeof u.rawInput.command === 'string') {
      const { command, description } = u.rawInput
      const startedAt = this.calls.get(id)?.startedAt ?? Date.now()
      const full = withScripts(command, this.cwd)
      this.calls.set(id, { command, full, startedAt })
      // Another agent that runs inside the turn is worth showing. Other commands are steps of the turn.
      if (agentCommand(full ?? command) && !this.work.has(id)) this.add({ id, kind: 'command', command, full, startedAt, state: 'running',
        name: typeof description === 'string' && description ? description.slice(0, 200) : command.slice(0, 200), inTurn: true })
    }
    const meta = u._meta?.claudeCode
    const response = record(meta) && meta.toolResponse
    // The response links a call to the task that outlives it.
    if (record(response)) {
      const task = typeof response.backgroundTaskId === 'string' ? this.work.get(response.backgroundTaskId) : undefined
      if (task) {
        this.work.delete(id)
        const call = this.calls.get(id)
        task.command = call?.command
        // The command can have written the script itself.
        task.full = call?.full ?? withScripts(call?.command ?? '', this.cwd)
        if (typeof response.backgroundOutputPath === 'string') task.output = response.backgroundOutputPath
      }
      const agent = typeof response.agentId === 'string' ? this.work.get(response.agentId) : undefined
      if (agent && typeof response.resolvedModel === 'string') agent.model = response.resolvedModel
    }
    if (u.status === 'completed' || u.status === 'failed') {
      const own = this.work.get(id)
      if (own?.state === 'running') this.end(own, u.status)
      this.calls.delete(id)
    }
  }

  notification(method: string, params: unknown, sink: AgentSink) {
    if (method !== '_claude/sdkMessage' || !record(params) || !record(params.message)) return
    const m = params.message
    if (m.type === 'result') {
      const failed = m.is_error === true || (typeof m.subtype === 'string' && m.subtype !== 'success')
      // An empty result comes before the turn that answers it.
      if (m.num_turns !== 0 || failed) sink.working(false, failed)
      return
    }
    if (m.type === 'command_lifecycle') {
      if (m.state === 'queued' && typeof m.command_uuid === 'string') sink.received(m.command_uuid)
      return
    }
    switch (m.subtype) {
      case 'session_state_changed':
        if (m.state !== 'running' && m.state !== 'idle') return
        this.running = m.state === 'running'
        // The state is idle only when no agent works any more, for example after a stopped turn.
        if (!this.running) this.stopAgents()
        return sink.working(this.running)
      // The state stays `running` while background agents live, so only `init`
      // marks the turns that they start.
      case 'init': if (this.running) sink.working(true); return
      case 'background_tasks_changed': return this.background(m.tasks, sink)
    }
    const task = typeof m.task_id === 'string' ? this.work.get(m.task_id) : undefined
    switch (m.subtype) {
      case 'task_started':
        if (typeof m.task_id !== 'string' || m.ambient === true || (m.task_type !== 'local_agent' && !task)) return
        this.add({ ...(task ?? this.item(m)), prompt: typeof m.prompt === 'string' ? m.prompt.slice(0, 4000) : task?.prompt,
          parent: typeof m.parent_task_id === 'string' ? m.parent_task_id : undefined })
        break
      case 'task_progress':
        if (task && record(m.usage) && typeof m.usage.total_tokens === 'number') task.tokens = m.usage.total_tokens
        break
      case 'task_updated': {
        const status = record(m.patch) && m.patch.status
        if (task && (status === 'completed' || status === 'failed')) this.end(task, status)
        else if (task && status === 'killed') this.end(task, 'stopped')
        break
      }
      case 'task_notification':
        if (task && (m.status === 'completed' || m.status === 'failed' || m.status === 'stopped')) this.end(task, m.status)
    }
  }

  /** No agent works any more. The CLI does not report each one, for example after a failure. */
  stopAgents() {
    for (const task of this.work.values()) if (task.kind === 'agent') this.end(task, 'stopped')
  }

  private item(task: Record<string, unknown>): Work {
    return {
      id: String(task.task_id), kind: task.task_type === 'local_agent' ? 'agent' : 'command', state: 'running',
      name: typeof task.description === 'string' ? task.description.slice(0, 200) : '',
      type: typeof task.subagent_type === 'string' ? task.subagent_type : undefined,
      startedAt: typeof task.start_time === 'number' ? task.start_time : Date.now()
    }
  }

  private add(work: Work) {
    this.work.set(work.id, work)
    for (const [id, old] of this.work) {
      if (this.work.size <= kept) break
      if (old.state !== 'running') this.work.delete(id)
    }
  }

  private end(task: Work, state: 'completed' | 'failed' | 'stopped') {
    if (task.state !== 'running') return
    task.state = state
    task.endedAt = Date.now()
  }

  // Each message lists every live task.
  private background(value: unknown, sink: AgentSink) {
    if (!Array.isArray(value)) return
    const live = new Set<string>()
    for (const task of value) {
      if (!record(task) || typeof task.task_id !== 'string' || task.ambient === true) continue
      live.add(task.task_id)
      // A resumed task keeps its ID.
      const known = this.work.get(task.task_id)
      if (known?.state !== 'running') this.add({ ...known, ...this.item(task), endedAt: undefined })
    }
    // The state normally arrives first. A task that only vanished has ended too.
    for (const id of this.listed) {
      const task = this.work.get(id)
      if (task && !live.has(id)) this.end(task, 'completed')
    }
    this.listed = live
    // Subagents have their own cards.
    sink.header({ background: [...live].flatMap(id => {
      const { kind, name, startedAt } = this.work.get(id)!
      return kind === 'command' ? [{ id, name, startedAt }] : []
    }) })
  }
}
