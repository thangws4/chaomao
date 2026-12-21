import type { SessionUpdate } from '@agentclientprotocol/sdk/unstable'
import { l10n } from 'vscode'
import { safeName } from '../../../providers/common'
import { record } from '../common'
import type { AgentSink } from '../../agents'

interface Card { name: string; task: string; state: string }

function activity(state: string | undefined) {
  switch (state) {
    case 'running': return l10n.t('Đang chạy')
    case 'idle': return l10n.t('Đang rảnh')
    case 'requires_action': return l10n.t('Cần thao tác')
    default: return l10n.t('Chưa rõ trạng thái')
  }
}

export class Subagents {
  private readonly children = new Map<string, Card>()
  private readonly launches = new Map<string, string>()

  observe(update: SessionUpdate, sink: AgentSink) {
    if (update.sessionUpdate === 'subagent_update') {
      const { sessionId, title, description, state } = update
      const previous = this.children.get(sessionId)
      const card = {
        name: (title === undefined ? previous?.name : title) || l10n.t('Trợ lý phụ'),
        task: (description === undefined ? previous?.task : description) ?? '',
        state: state === undefined && previous ? previous.state : activity(state?.state)
      }
      this.children.set(sessionId, card)
      sink.put({ kind: 'subagent', ...card }, 'child:' + sessionId)
      return
    }
    if (update.sessionUpdate !== 'tool_call' && update.sessionUpdate !== 'tool_call_update') return
    // agy 1.6.1 can report only the launch. Completion of invoke_subagent
    // says nothing about the child's outcome. Never read local transcripts
    // or echo the delegated Prompt.
    const { toolCallId, rawInput, status } = update
    const launch = update.name === 'invoke_subagent' || (!update.name && update.title === 'Run invoke_subagent')
    let name = this.launches.get(toolCallId)
    if (!name && !launch) return
    if (record(rawInput)) {
      name = safeName(rawInput.Role) ?? safeName(rawInput.TypeName) ?? name
    }
    name ??= l10n.t('Trợ lý phụ')
    if (status === 'completed') sink.put({ kind: 'subagent', name,
      task: l10n.t('Đã khởi chạy'), state: activity(undefined) }, 'launch:' + toolCallId)
    if (status === 'failed' || status === 'completed') this.launches.delete(toolCallId)
    else this.launches.set(toolCallId, name)
  }
}
