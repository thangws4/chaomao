import { dirname, join } from 'node:path'
import { l10n } from 'vscode'
import { exec } from '../../../core/exec'
import { LaunchError, record } from '../common'
import type { Agent } from '../../agents'
import { ClaudeUsage } from './usage'
import { Subagents } from './subagents'
import { ClaudeTurns, turnMessages } from './turns'

export class OutdatedClaude extends LaunchError {
  constructor() { super(l10n.t('Update Claude Code to 2.1.327 or later.')) }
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
    if (error.code === -32003 || data.errorKind === 'quota_exhausted' ||
        (record(data.rateLimit) && data.rateLimit.status === 'rejected' && data.rateLimit.isUsingOverage !== true)) return 'quota'
  }
}

const exitModes: Record<string, string | undefined> = {
  'exit-plan-default': 'default', 'exit-plan-accept-edits': 'acceptEdits', 'exit-plan-auto': 'auto'
}

export const claude: Agent = (cli, bundle, env) => {
  const launch = { ...env, ELECTRON_RUN_AS_NODE: '1', CLAUDE_CODE_EXECUTABLE: cli }
  const usage = new ClaudeUsage()
  const children = new Subagents()
  const turns = new ClaudeTurns()
  // Pass only the display flag. The adapter's CLAUDE_CODE_THINKING_DISPLAY also
  // turns thinking on for users who disabled it.
  const meta = (flags = {}) => ({ claudeCode: { emitRawSDKMessages: turnMessages, options: {
    allowDangerouslySkipPermissions: false, enableFileCheckpointing: true, extraArgs: { 'thinking-display': 'summarized', ...flags } } } })
  return {
    allowedModes: ['default', 'acceptEdits', 'plan', 'auto'], classify,
    sessionNotices: true, questions: true, cursors: true, newConversationMode: 'auto',
    autoModeFallback: {
      // The SDK can report Manual; the ACP adapter can switch to Accept Edits.
      modes: ['default', 'acceptEdits'],
      isNotice: u => u.sessionUpdate === 'notice' && u.severity === 'warning' && u.title === 'Auto mode unavailable' &&
        u.description === 'The selected model does not support Auto mode; using Accept edits instead.'
    },
    permissionMode(tool, option) {
      const { optionId, kind } = option
      // The answer to a plan names its mode, so it is an explicit choice. Never offer to skip all permissions.
      if (optionId.startsWith('exit-plan-')) return exitModes[optionId] ?? null
      const meta = tool._meta?.claudeCode
      const name = tool.name ?? (record(meta) && meta.toolName)
      if (name === 'EnterPlanMode' || (tool.kind === 'switch_mode' && tool.title === 'EnterPlanMode')) {
        return kind === 'allow_once' ? 'plan' : null
      }
      // A persistent write grant can include setMode(acceptEdits) in 0.119.2. The title check
      // also covers a NotebookEdit request (kind `other`) that arrives without `name`.
      if (name === 'ExitPlanMode' || (optionId === 'allow-with-updates' && (tool.kind === 'edit' ||
          name === 'Edit' || name === 'Write' || name === 'NotebookEdit' || tool.title === 'NotebookEdit'))) return null
    },
    file: process.execPath, args: [bundle], mode: 'default', env: launch,
    editInput(input, { before, after }) {
      if (!record(input) || typeof input.file_path !== 'string') return
      if (typeof input.content === 'string') return { ...input, content: after }
      if (typeof input.old_string === 'string') return { ...input, old_string: before, new_string: after, replace_all: false }
    },
    async rewind(session, message, cwd, apply) {
      const { code, stdout } = await exec(process.execPath, [join(dirname(bundle), 'rewind.mjs'), session, message, ...(apply ? ['apply'] : [])],
        { cwd, env: launch, timeoutMs: 30_000 })
      if (code !== 0) throw new Error('rewind')
      const result: unknown = JSON.parse(stdout)
      if (!record(result) || result.canRewind !== true) return
      return Array.isArray(result.filesChanged) ? result.filesChanged.filter(file => typeof file === 'string') : []
    },
    // Claude Code ignores an MCP server with the name of its Chrome tools, so only the flag works.
    meta: meta(), browserMeta: meta({ chrome: null }),
    mapUpdate(u) {
      // Without this contract, a loaded conversation shows the summary as a message of the user.
      if (u.sessionUpdate === 'compaction_update') {
        const text = u.error ?? u.summary?.flatMap(c => c.type === 'text' ? [c.text] : []).join('\n')
        return { sessionUpdate: 'tool_call', toolCallId: u.compactionId, title: l10n.t('Compact conversation'), kind: 'think',
          status: u.status === 'in_progress' || u.status === 'completed' ? u.status : 'failed',
          ...(text && { content: [{ type: 'content', content: { type: 'text', text } }] }) }
      }
      return children.isAgent(u) ? null : undefined
    },
    tasks: () => turns.tasks(),
    backgroundTask(u) {
      const meta = u._meta?.claudeCode, response = record(meta) && meta.toolResponse
      return record(response) && typeof response.backgroundTaskId === 'string' ? response.backgroundTaskId : undefined
    },
    mayWrite(u) {
      const meta = u._meta?.claudeCode, name = record(meta) && meta.toolName
      return typeof name === 'string' && (name === 'NotebookEdit' || (name.startsWith('mcp__') && !name.startsWith('mcp__agent_accounts__')))
    },
    observe(event, sink) {
      switch (event.type) {
        case 'open': turns.cwd = event.cwd; return
        case 'notification':
          turns.notification(event.method, event.params, sink)
          return usage.notification(event.method, event.params, sink)
        case 'update':
          if (event.update.sessionUpdate === 'usage_update') return usage.update(event.update, sink)
          turns.update(event.update)
          return children.update(event.update, sink)
        case 'prompt': return usage.startTurn()
        case 'turn': return usage.endTurn(event.result, sink)
        case 'error':
          turns.stopAgents()
          // A rejected first request can fail before the first usage_update.
          if (record(event.error) && record(event.error.data)) usage.rateLimit(event.error.data.rateLimit, sink)
          usage.endTurn(undefined, sink)
      }
    }
  }
}
