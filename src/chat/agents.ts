import type { InitializeResponse, LoadSessionResponse, NewSessionResponse, PromptResponse, SessionUpdate } from '@agentclientprotocol/sdk/unstable'
import { isAbsolute, join } from 'node:path'
import type { Account, ProviderAdapter, ProviderId } from '../core/types'
import { childEnv, type Env } from '../core/env'
import { claude } from './agents/claude'
import { codex, missingNode } from './agents/codex'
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
  untestedCodex?: boolean
}

export type Agent = (cli: string, bundle: string, env: Env) => LaunchSpec
export const agents: Record<ProviderId, Agent> = { claude, codex, antigravity }

export class MissingNode extends Error {}
export class OutdatedClaude extends Error {}

export async function launchSpec(root: string, account: Account, adapter: ProviderAdapter, signal: AbortSignal) {
  if (account.provider !== adapter.id || (!account.isSystemDefault && adapter.isolationWarning?.())) throw Error('isolation')
  if (adapter.id === 'codex' && await missingNode(childEnv({}))) throw new MissingNode()
  const cli = await adapter.detectCli(signal)
  signal.throwIfAborted()
  if (!cli || !isAbsolute(cli.path)) return
  if (adapter.id === 'claude') {
    const [major, minor, patch] = cli.version.split(/[.-]/).map(Number)
    if (major < 2 || (major === 2 && (minor < 1 || (minor === 1 && patch < 327)))) throw new OutdatedClaude()
  }
  await adapter.prepareHome(account)
  signal.throwIfAborted()
  const bundle = join(root, 'dist', 'agents', adapter.id + '.mjs')
  const spec = agents[adapter.id](cli.path, bundle, {
    // Prevent adapter-owned logs and inherited startup/auth requests.
    APP_SERVER_LOGS: null, CLAUDE_AGENT_LOGS: null, CLAUDE_AGENT_ACP_PROTOCOL: null,
    DEFAULT_AUTH_REQUEST: null, CODEX_CONFIG: null, MODEL_PROVIDER: null,
    INITIAL_AGENT_MODE: null, DISABLE_MCP_CONFIG_FILTERING: null,
    ELECTRON_RUN_AS_NODE: null, CLAUDE_CODE_EXECUTABLE: null, CODEX_PATH: null,
    ...adapter.env(account, 'process')
  })
  if (adapter.id === 'codex' && cli.version !== '0.179.0') spec.untestedCodex = true
  return spec
}
