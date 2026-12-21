import { l10n } from 'vscode'
import { classifyQuota, LaunchError, record } from '../common'
import type { Agent } from '../../agents'
import { ClaudeUsage } from './usage'
import { Subagents } from './subagents'

export class OutdatedClaude extends LaunchError {
  constructor() { super(l10n.t('Hãy cập nhật Claude Code lên 2.1.327 hoặc mới hơn.')) }
}

export function checkClaude(version: string) {
  const match = /^(\d+)\.(\d+)\.(\d+)(-[\w.-]+)?$/.exec(version)
  if (!match) throw new OutdatedClaude()
  const [, major, minor, patch] = match.map(Number)
  if (major > 2 || (major === 2 && minor > 1)) return
  if (major === 2 && minor === 1 && (patch > 327 || (patch === 327 && !match[4]))) return
  throw new OutdatedClaude()
}

function classify(error: unknown) {
  if (record(error)) {
    const data = record(error.data) ? error.data : {}
    if (error.code === -32000 || data.errorKind === 'authentication_failed') return 'auth'
    if (error.code === -32003 || error.code === 429 || data.errorKind === 'rate_limit' ||
        data.errorKind === 'quota_exhausted' || record(data.rateLimit) && data.rateLimit.status === 'rejected') return 'quota'
  }
  return classifyQuota(error)
}

export const claude: Agent = (cli, bundle, env) => {
  const usage = new ClaudeUsage()
  const children = new Subagents()
  return {
    allowedModes: ['default', 'plan'], classify,
    file: process.execPath, args: [bundle], mode: 'default',
    env: { ...env, ELECTRON_RUN_AS_NODE: '1', CLAUDE_CODE_EXECUTABLE: cli },
    meta: { claudeCode: { options: { allowDangerouslySkipPermissions: false } } },
    mapUpdate: u => children.isAgent(u) ? null : undefined,
    observe(event, sink) {
      switch (event.type) {
        case 'notification': return usage.notification(event.method, event.params, sink)
        case 'update':
          if (event.update.sessionUpdate === 'usage_update') return usage.update(event.update, sink)
          return children.update(event.update, sink)
        case 'turn': return usage.endTurn(event.result, sink)
        case 'error':
          // A rejected first request can fail before the first usage_update.
          if (record(event.error) && record(event.error.data)) usage.rateLimit(event.error.data.rateLimit, sink)
          usage.endTurn(undefined, sink)
      }
    }
  }
}
