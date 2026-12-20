import type { InitializeResponse, LoadSessionResponse, NewSessionResponse, PromptResponse, SessionUpdate } from '@agentclientprotocol/sdk/unstable'
import { isAbsolute, join } from 'node:path'
import type { Account, ProviderAdapter, ProviderId } from '../core/types'
import type { Env } from '../core/env'
import { claude } from './agents/claude'
import { codex } from './agents/codex'
import { antigravity } from './agents/antigravity'

// Events stay on the host. Each launch can install a per-session observer.
export type AgentEvent =
  | { type: 'initialize'; result: InitializeResponse }
  | { type: 'open'; result: NewSessionResponse | LoadSessionResponse }
  | { type: 'update'; update: SessionUpdate }
  | { type: 'notification'; method: string; params: unknown }
  | { type: 'turn'; result: PromptResponse }

export interface LaunchSpec {
  observe?(event: AgentEvent): void
  file: string
  args: string[]
  env: Env
  mode: string
  meta?: Record<string, unknown>
}

export type Agent = (cli: string, bundle: string, env: Env) => LaunchSpec
export const agents: Record<ProviderId, Agent> = { claude, codex, antigravity }

export async function launchSpec(root: string, account: Account, adapter: ProviderAdapter, signal: AbortSignal) {
  if (account.provider !== adapter.id || (!account.isSystemDefault && adapter.isolationWarning?.())) throw Error('isolation')
  const cli = await adapter.detectCli(signal)
  signal.throwIfAborted()
  if (!cli || !isAbsolute(cli.path)) return
  await adapter.prepareHome(account)
  signal.throwIfAborted()
  const bundle = join(root, 'dist', 'agents', adapter.id + '.mjs')
  return agents[adapter.id](cli.path, bundle, {
    ELECTRON_RUN_AS_NODE: null, CLAUDE_CODE_EXECUTABLE: null, CODEX_PATH: null,
    ...adapter.env(account, 'process')
  })
}
