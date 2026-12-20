import type { Agent } from '../agents'

export const codex: Agent = (cli, bundle, env) => ({
  file: process.execPath, args: [bundle], mode: 'read-only',
  env: { ...env, ELECTRON_RUN_AS_NODE: '1', CODEX_PATH: cli }
})
