import { l10n } from 'vscode'
import { LaunchError } from '../common'
import { open } from 'node:fs/promises'
import { resolveCli } from '../../../core/exec'
import { mapUpdate, thread } from './updates'
import { notification, quota } from './usage'
import type { Agent } from '../../agents'

export class MissingNode extends LaunchError {
  constructor() { super(l10n.t('Codex installed via npm requires node in the VS Code PATH.')) }
}

/** What only an answer of the model brings. Usage and the state of the session also change while Codex connects again. */
const progress = new Set(['agent_message_chunk', 'agent_thought_chunk', 'tool_call', 'tool_call_update', 'plan'])

export const codex: Agent = (cli, bundle, env, version) => {
  const steps = new Set<string>()
  let turn = 0
  return {
    file: process.execPath, args: [bundle], mode: 'read-only',
    allowedModes: ['read-only', 'workspace-write', 'agent'],
    env: { ...env, ELECTRON_RUN_AS_NODE: '1', CODEX_PATH: cli },
    notice: version && version !== '0.180.0' ? l10n.t('This Codex version differs from version 0.180.0, which was tested with the adapter.') : undefined,
    classify: error => quota(error) ? 'quota' : undefined,
    // The adapter can report read-only but omit sandbox and reviewer at turn/start
    // until set_mode clears restoredPermissions, including after session/load.
    confirmMode: true, questions: true, cursors: true, newConversationMode: 'agent',
    mapUpdate: update => mapUpdate(update, steps),
    observe(event, sink) {
      if (event.type === 'notification') {
        notification(event.method, event.params, sink)
      }
      if (event.type === 'update' && event.update.sessionUpdate === 'session_info_update') {
        thread(event.update._meta?.codex, sink, 'codex-error-' + turn)
      }
      if (event.type === 'turn' || event.type === 'error' || event.type === 'open') {
        steps.clear()
        turn++
      }
      if (event.type === 'update' ? progress.has(event.update.sessionUpdate) : event.type !== 'notification') sink.header({ reconnecting: undefined })
    }
  }
}

// npm's launcher needs Node even for --version. Native executables do not.
export async function checkNode(env: NodeJS.ProcessEnv, windows = process.platform === 'win32') {
  if (resolveCli(windows ? 'node.exe' : 'node', env, windows)) return
  const cli = resolveCli('codex', env, windows)
  if (!cli || (windows && !/\.(cmd|bat)$/i.test(cli))) return
  const file = await open(cli, 'r')
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(1024), 0, 1024, 0)
    const launcher = buffer.toString('utf8', 0, bytesRead)
    const needsNode = windows ? /\b_prog=node\b|^\s*@?node(?:\.exe)?\s/im :
      /^#![ \t]*\S*\/env[ \t]+(?:-S[ \t]+)?node(?:\s|$)/
    if (needsNode.test(launcher)) throw new MissingNode()
  } finally { await file.close() }
}
