import type { SessionUpdate } from '@agentclientprotocol/sdk/unstable'
import type { SubagentState } from '../../model'
import type { AgentSink } from '../../agents'
import { record } from '../common'

type Card = { name: string; task: string; state: SubagentState }
const text = (value: unknown) => typeof value === 'string' && value.trim() ? value : undefined

// With clientCapabilities={} the pinned adapter renders Agent/Task as
// incremental tool calls. Keep their IDs private and fold refinements into
// one card. Native ACP lifecycle updates use child session IDs instead.
export class Subagents {
  private cards = new Map<string, Card>()

  isAgent(u: SessionUpdate) {
    if (u.sessionUpdate !== 'tool_call' && u.sessionUpdate !== 'tool_call_update') return false
    const meta = u._meta?.claudeCode
    const name = u.name ?? (record(meta) && meta.toolName)
    return name === 'Agent' || name === 'Task' || this.cards.has('tool:' + u.toolCallId)
  }

  update(u: SessionUpdate, sink: AgentSink) {
    if (u.sessionUpdate === 'tool_call' || u.sessionUpdate === 'tool_call_update') {
      if (!this.isAgent(u)) return
      const input = record(u.rawInput) ? u.rawInput : {}
      this.put('tool:' + u.toolCallId, {
        name: text(input.name) ?? text(input.subagent_type),
        task: text(input.description) ?? text(u.title),
        state: u.status === 'in_progress' ? 'running' : u.status ?? undefined
      }, sink)
    } else if (u.sessionUpdate === 'subagent_update') {
      const state = u.state?.state
      const stop = u.state && 'stopReason' in u.state && u.state.stopReason
      const idle = stop === 'error' ? 'failed' : stop === 'cancelled' ? 'cancelled' : 'completed'
      this.put('child:' + u.sessionId, {
        name: u.title === null ? 'Agent' : u.title, task: u.description === null ? '' : u.description,
        state: state === 'idle' ? idle : state === 'running' || state === 'requires_action' ? state : undefined
      }, sink)
    }
  }

  private put(key: string, patch: Partial<Card>, sink: AgentSink) {
    const prior = this.cards.get(key)
    const card = {
      name: patch.name ?? prior?.name ?? 'Agent',
      task: patch.task ?? prior?.task ?? '',
      state: patch.state ?? prior?.state ?? 'running'
    }
    this.cards.set(key, card)
    sink.put({ kind: 'subagent', ...card }, key)
  }
}
