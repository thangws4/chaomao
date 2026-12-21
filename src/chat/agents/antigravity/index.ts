import type { PlanEntry } from '@agentclientprotocol/sdk/unstable'
import { commands, l10n, window, workspace } from 'vscode'
import { LaunchError, record } from '../common'
import type { Agent } from '../../agents'
import { turnUsage } from '../../../providers/antigravity/turnUsage'
import { safeName } from '../../../providers/common'
import { eligibility, errorAccess, noticeAccess } from './access'
import { Subagents } from './subagents'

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

function polling() {
  return workspace.isTrusted && workspace.getConfiguration('agentAccounts.antigravity').get('usagePolling', true)
}

function refresh(id: string) {
  if (!window.state.focused || !polling()) return
  void commands.executeCommand('agentAccounts.refresh', id).then(undefined, () => {})
}

export const antigravity: Agent = (cli, _bundle, env) => {
  // The v1 terminal opt-in does not establish isolation for ACP (M2).
  if (env.HOME != null || env.AGY_CLI_FORCE_FILE_TOKEN_STORAGE != null) {
    throw new LaunchError(l10n.t('Chat Antigravity chỉ hỗ trợ System default.'))
  }
  const usage = turnUsage.get(env)
  const subagents = new Subagents()
  const stepTools = new Set<string>()
  return {
    file: cli, args: ['acp'], mode: 'default', env,
    allowedModes: ['default', 'plan'],
    permissionMode(tool, option) {
      if (tool.kind !== 'switch_mode') return
      if (option.kind !== 'allow_once') return null
      if (option.optionId !== 'allow_once' && option.optionId !== 'allow') return option.optionId
      const input = tool.rawInput
      if (!record(input)) return null
      const mode = input.modeId ?? input.mode
      return typeof mode === 'string' ? mode : null
    },
    classify(error) {
      const reason = errorAccess(error)
      return reason === 'eligibility' ? { message: eligibility() } : reason
    },
    observe(event, sink) {
      switch (event.type) {
        case 'open': {
          const meta = event.result._meta?.antigravity
          const plan = record(meta) && record(meta.tier) && safeName(meta.tier.name)
          if (plan) sink.usage({ plan })
          break
        }
        case 'turn':
          if (usage && polling()) usage.schedule(refresh)
          break
        case 'notification':
          if (event.method === '_auth/status_update' && record(event.params) &&
              event.params.state === 'unauthenticated') sink.login()
          break
        case 'update': {
          const u = event.update
          if (u.sessionUpdate === 'notice') {
            const reason = noticeAccess(u.title, u.description)
            if (reason === 'auth') sink.login()
            if (reason === 'eligibility') sink.put({ kind: 'error', retryable: false, message: eligibility() })
          }
          subagents.observe(u, sink)
        }
      }
    },
    mapUpdate(u) {
      if (u.sessionUpdate === 'notice' && noticeAccess(u.title, u.description)) return null
      if (u.sessionUpdate !== 'tool_call' && u.sessionUpdate !== 'tool_call_update') return
      if (u.name === 'update_steps') stepTools.add(u.toolCallId)
      if (!stepTools.has(u.toolCallId)) return
      const entries = steps(u.rawInput)
      if (u.status === 'completed' || u.status === 'failed') stepTools.delete(u.toolCallId)
      if (!entries) return null
      return { sessionUpdate: 'plan', entries }
    }
  }
}
