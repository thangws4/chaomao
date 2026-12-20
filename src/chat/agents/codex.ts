import { open } from 'node:fs/promises'
import { resolveCli } from '../../core/exec'
import type { Agent } from '../agents'

export const codex: Agent = (cli, bundle, env) => ({
  file: process.execPath, args: [bundle], mode: 'read-only',
  env: { ...env, ELECTRON_RUN_AS_NODE: '1', CODEX_PATH: cli }
})

// The npm shim cannot even answer --version if env cannot find node.
export async function missingNode(env: NodeJS.ProcessEnv) {
  if (process.platform === 'win32' || resolveCli('node', env)) return false
  const cli = resolveCli('codex', env)
  if (!cli) return false
  const file = await open(cli, 'r')
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(256), 0, 256, 0)
    return /^#![ \t]*\S*\/env[ \t]+(?:-S[ \t]+)?node(?:\s|$)/.test(buffer.toString('utf8', 0, bytesRead))
  } finally { await file.close() }
}
