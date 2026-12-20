import type { PlanEntry } from '@agentclientprotocol/sdk/unstable'
import { l10n } from 'vscode'
import { classifyQuota, record } from '../common'
import type { Agent } from '../../agents'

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

export const antigravity: Agent = (cli, _bundle, env) => {
  const stepTools = new Set<string>()
  return {
    file: cli, args: ['acp'], mode: 'default', env,
    allowedModes: ['default', 'plan'], classify: classifyQuota,
    mapUpdate(u) {
      if (u.sessionUpdate !== 'tool_call' && u.sessionUpdate !== 'tool_call_update') return
      if (u.name !== 'update_steps' && !stepTools.has(u.toolCallId)) return
      const entries = steps(u.rawInput)
      if (!entries) return stepTools.has(u.toolCallId) ? null : undefined
      stepTools.add(u.toolCallId)
      return { sessionUpdate: 'plan', entries }
    }
  }
}
