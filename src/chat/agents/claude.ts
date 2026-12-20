import type { Agent } from '../agents'

export const claude: Agent = (cli, bundle, env) => ({
  file: process.execPath, args: [bundle], mode: 'default',
  env: { ...env, ELECTRON_RUN_AS_NODE: '1', CLAUDE_CODE_EXECUTABLE: cli },
  meta: { claudeCode: { options: { allowDangerouslySkipPermissions: false } } }
})
