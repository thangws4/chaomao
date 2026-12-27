import type { PlanEntry, SessionUpdate } from '@agentclientprotocol/sdk/unstable'
import { l10n } from 'vscode'
import type { AgentSink } from '../../agents'
import { record } from '../common'
import { quota, quotaMessage } from './usage'

function plan(input: unknown): SessionUpdate | undefined {
  if (!record(input) || !Array.isArray(input.steps)) return
  const entries: PlanEntry[] = []
  for (const step of input.steps) {
    if (!record(step)) return
    const content = step.title ?? step.step
    if (typeof content !== 'string') return
    const status = step.status === 'completed' || step.status === 'done' ? 'completed' :
      step.status === 'in_progress' || step.status === 'inProgress' ? 'in_progress' : 'pending'
    entries.push({ content, status, priority: 'medium' })
  }
  return { sessionUpdate: 'plan', entries }
}

export function mapUpdate(u: SessionUpdate, steps: Set<string>) {
  if (u.sessionUpdate === 'available_commands_update') {
    return { ...u, availableCommands: u.availableCommands.filter(c => c.name !== 'logout') }
  }
  // The adapter emits /status as one local reply including account email and session ID.
  if (u.sessionUpdate === 'agent_message_chunk' && u.content.type === 'text' && u.content.text.startsWith('**Model:** ')) {
    const text = u.content.text.replace(/^\*\*(?:Account|Session):\*\* .*\n?/gm, '')
    return { ...u, content: { ...u.content, text } }
  }
  // Native ACP plans go straight to Transcript. Some tools send step updates by ID.
  if (u.sessionUpdate !== 'tool_call' && u.sessionUpdate !== 'tool_call_update') return
  if (u.name !== 'update_steps' && !steps.has(u.toolCallId)) return
  steps.add(u.toolCallId)
  return plan(u.rawInput) ?? null
}

export function thread(meta: unknown, sink: AgentSink, errorKey: string) {
  if (!record(meta)) return
  if (meta.closed === true || typeof meta.archived === 'boolean') {
    const text = meta.closed === true ? l10n.t('Codex closed the session. Open a new session.') :
      meta.archived ? l10n.t('Codex archived the session.') : l10n.t('Codex restored the session.')
    sink.put({ kind: 'notice', text }, 'codex-thread')
  }
  // Codex continues on its own after an answer to a question that did not block the turn.
  const status = record(meta.threadStatus) ? meta.threadStatus.type : undefined
  if (status === 'active') sink.working(true)
  else if (status === 'idle' || status === 'systemError') sink.working(false, status === 'systemError')
  const error = meta.error
  if (record(error) && typeof error.message === 'string') {
    const retryable = error.willRetry === true
    if (!retryable && error.codexErrorInfo === 'unauthorized') return sink.login()
    if (retryable) {
      // The kind of the error only. Its message can contain private data.
      const info = error.codexErrorInfo
      sink.log('Codex reconnects · ' + (typeof info === 'string' ? info : record(info) ? Object.keys(info).join(', ') : 'unknown reason'))
      return sink.header({ reconnecting: true })
    }
    const message = quota(error) ? quotaMessage() : l10n.t('Codex encountered an error during this turn.')
    sink.put({ kind: 'error', quota: quota(error), retryable, message }, errorKey)
  } else if (status === 'systemError') {
    sink.put({ kind: 'error', retryable: false, message: l10n.t('The Codex session encountered a system error.') }, errorKey)
  }
}
