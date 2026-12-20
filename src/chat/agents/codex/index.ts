import { l10n } from 'vscode'
import { classifyQuota, record, LaunchError } from '../common'
import { open } from 'node:fs/promises'
import { resolveCli } from '../../../core/exec'
import type { Agent } from '../../agents'

export class MissingNode extends LaunchError {
  constructor() { super(l10n.t('Codex cài bằng npm cần node trong PATH của VS Code.')) }
}

export const codex: Agent = (cli, bundle, env, version) => ({
  notice: version && version !== '0.179.0' ? l10n.t('Bản Codex này khác bản 0.179.0 đã kiểm thử với adapter.') : undefined,
  classify: classifyQuota,
  observe(event, sink) {
    if (event.type !== 'update' || event.update.sessionUpdate !== 'session_info_update') return
    const codex = event.update._meta?.codex
    const error = record(codex) && codex.error
    if (!record(error) || typeof error.message !== 'string') return
    const retryable = error.willRetry === true
    sink.put({ kind: 'error', retryable, message: retryable ?
      l10n.t('Codex gặp lỗi và sẽ thử lại.') : l10n.t('Codex gặp lỗi trong lượt này.') })
  },
  file: process.execPath, args: [bundle], mode: 'read-only',
  env: { ...env, ELECTRON_RUN_AS_NODE: '1', CODEX_PATH: cli }
})

// The npm shim cannot even answer --version if env cannot find node.
export async function checkNode(env: NodeJS.ProcessEnv) {
  if (process.platform === 'win32' || resolveCli('node', env)) return
  const cli = resolveCli('codex', env)
  if (!cli) return
  const file = await open(cli, 'r')
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(256), 0, 256, 0)
    if (/^#![ \t]*\S*\/env[ \t]+(?:-S[ \t]+)?node(?:\s|$)/.test(buffer.toString('utf8', 0, bytesRead))) throw new MissingNode()
  } finally { await file.close() }
}
