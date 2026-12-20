import { l10n } from 'vscode'
import { classifyQuota, LaunchError } from '../common'
import type { Agent } from '../../agents'

export class OutdatedClaude extends LaunchError {
  constructor() { super(l10n.t('Hãy cập nhật Claude Code lên 2.1.327 hoặc mới hơn.')) }
}

export function checkClaude(version: string) {
  const [major, minor, patch] = version.split(/[.-]/).map(Number)
  if (major < 2 || (major === 2 && (minor < 1 || (minor === 1 && patch < 327)))) throw new OutdatedClaude()
}

export const claude: Agent = (cli, bundle, env) => ({
  allowedModes: ['default', 'plan'], classify: classifyQuota,
  file: process.execPath, args: [bundle], mode: 'default',
  env: { ...env, ELECTRON_RUN_AS_NODE: '1', CLAUDE_CODE_EXECUTABLE: cli },
  meta: { claudeCode: { options: { allowDangerouslySkipPermissions: false } } }
})
