import type { Agent } from '../agents'

export const antigravity: Agent = (cli, _bundle, env) => ({
  file: cli, args: ['acp'], mode: 'default', env
})
