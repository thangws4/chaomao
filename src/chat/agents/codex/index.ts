import { l10n } from 'vscode'
import { LaunchError } from '../common'
import { open } from 'node:fs/promises'
import { resolveCli } from '../../../core/exec'
import { mapUpdate, thread } from './updates'
import { notification, quota } from './usage'
import type { Agent } from '../../agents'

export class MissingNode extends LaunchError {
  constructor() { super(l10n.t('Codex cài bằng npm cần node trong PATH của VS Code.')) }
}

export const codex: Agent = (cli, bundle, env, version) => {
  const steps = new Set<string>()
  let turn = 0
  return {
    // Session confirms this ACP mode before the first prompt, including on load.
    file: process.execPath, args: [bundle], mode: 'read-only',
    env: { ...env, ELECTRON_RUN_AS_NODE: '1', CODEX_PATH: cli },
    notice: version && version !== '0.179.0' ? l10n.t('Bản Codex này khác bản 0.179.0 đã kiểm thử với adapter.') : undefined,
    classify: error => quota(error) ? 'quota' : undefined,
    mapUpdate(update) {
      if (!turn && update.sessionUpdate === 'current_mode_update') return null
      return mapUpdate(update, steps)
    },
    observe(event, sink) {
      if (event.type === 'open' && event.result.modes) {
        // 2.16.1 may label restored permissions read-only while omitting the
        // sandbox and reviewer at turn/start. Retain choices, discard the
        // initial assertion so Session always confirms via session/set_mode.
        const { availableModes } = event.result.modes
        delete event.result.modes
        sink.header({ modes: availableModes.map(({ id, name }) => ({ id, name })) })
      }
      if (event.type === 'notification') notification(event.method, event.params, sink)
      if (event.type === 'update' && event.update.sessionUpdate === 'session_info_update') {
        thread(event.update._meta?.codex, sink, 'codex-error-' + turn)
      }
      if (event.type === 'turn' || event.type === 'error' || event.type === 'open') {
        steps.clear()
        turn++
      }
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
