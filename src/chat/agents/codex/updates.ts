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
  // 2.16.1 emits /status as one local reply including account email and session ID.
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
    const text = meta.closed === true ? l10n.t('Codex đã đóng phiên. Hãy mở phiên mới.') :
      meta.archived ? l10n.t('Codex đã lưu trữ phiên.') : l10n.t('Codex đã khôi phục phiên.')
    sink.put({ kind: 'notice', text }, 'codex-thread')
  }
  const error = meta.error
  if (record(error) && typeof error.message === 'string') {
    const retryable = error.willRetry === true
    if (!retryable && error.codexErrorInfo === 'unauthorized') return sink.login()
    const message = retryable ? l10n.t('Codex gặp lỗi và sẽ thử lại.') :
      quota(error) ? quotaMessage() : l10n.t('Codex gặp lỗi trong lượt này.')
    sink.put({ kind: 'error', retryable, message }, errorKey)
  } else if (record(meta.threadStatus) && meta.threadStatus.type === 'systemError') {
    sink.put({ kind: 'error', retryable: false, message: l10n.t('Phiên Codex gặp lỗi hệ thống.') }, errorKey)
  }
}
