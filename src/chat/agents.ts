import type { InitializeResponse, LoadSessionResponse, NewSessionResponse, PromptResponse, RequestPermissionRequest, SessionUpdate } from '@agentclientprotocol/sdk/unstable'
import { isAbsolute, join } from 'node:path'
import type { Account, ProviderAdapter, ProviderId } from '../core/types'
import type { FileEdit } from './edits'
import type { ChatItem } from './model'
import type { Header, TabUsage } from './protocol'
import { childEnv, type Env } from '../core/env'
import { claude, checkClaude } from './agents/claude'
import { codex, checkNode } from './agents/codex'
import { antigravity } from './agents/antigravity'

// Events stay on the host. Each launch can install a per-session observer.
export type AgentEvent =
  | { type: 'initialize'; result: InitializeResponse }
  | { type: 'open'; result: NewSessionResponse | LoadSessionResponse; cwd: string }
  | { type: 'prompt' }
  | { type: 'update'; update: SessionUpdate }
  | { type: 'notification'; method: string; params: unknown }
  | { type: 'turn'; result: PromptResponse }
  | { type: 'error'; phase: 'open' | 'prompt'; error: unknown }

type WithoutId<T> = T extends unknown ? Omit<T, 'id'> : never
export interface AgentSink {
  put(item: WithoutId<ChatItem>, key?: string): void
  header(value: Partial<Omit<Header, 'account' | 'provider' | keyof TabUsage>>): void
  usage(value: TabUsage): void
  /** The CLI started or ended a turn, with or without a prompt. */
  working(active: boolean, failed?: boolean): void
  /** The CLI took the user's message and gave it this ID. */
  received(id: string): void
  login(): void
  fail(message: string): void
  /** Writes a line to the log of the extension, for problems that the chat shows only briefly. */
  log(line: string): void
}

/** A background command, another agent's CLI, or a subagent. */
export interface Work {
  id: string
  kind: 'command' | 'agent'
  name: string
  state: 'running' | 'completed' | 'failed' | 'stopped'
  startedAt: number
  endedAt?: number
  type?: string
  parent?: string
  model?: string
  tokens?: number
  command?: string
  /** The command with the scripts that it runs, if one of them starts another agent's CLI. */
  full?: string
  prompt?: string
  /** The file where the CLI stores the output of a background command. */
  output?: string
  /** The command runs inside the turn, so only stopping the turn stops it. */
  inTurn?: boolean
}

export interface LaunchSpec {
  observe?(event: AgentEvent, sink: AgentSink): void
  mapUpdate?(update: SessionUpdate): SessionUpdate | null | undefined
  /** Commands and subagents that the CLI started, oldest first. */
  tasks?(): Work[]
  classify?(error: unknown, phase: 'open' | 'prompt'): 'auth' | 'quota' | { message: string } | undefined
  confirmMode?: boolean
  newConversationMode?: 'auto' | 'agent'
  sessionNotices?: boolean
  /** The adapter can ask the user questions through forms. */
  questions?: boolean
  /** The adapter reports where a conversation can be forked. */
  cursors?: boolean
  /** Without cursors, the metadata of a fork that ends with the turn of a response. */
  forkAfter?(messageId: string): Record<string, unknown>
  /** Restores the files that the agent edited since a message. Without `apply`, it only lists them. Returns nothing if no copy exists. */
  rewind?(session: string, message: string, cwd: string, apply: boolean): Promise<string[] | undefined>
  /** The task that goes on in the background after the call of a command has ended. `tasks` has it. */
  backgroundTask?(update: SessionUpdate): string | undefined
  /** Whether a tool that is neither a command nor an edit tool can write files, for example one of an MCP server. */
  mayWrite?(update: SessionUpdate): boolean
  /** The input of a tool that writes a file as the user has edited it. Without it, the extension writes the file. */
  editInput?(input: unknown, edit: FileEdit): Record<string, unknown> | undefined
  autoModeFallback?: { modes: readonly string[]; isNotice(update: SessionUpdate): boolean }
  permissionMode?(tool: RequestPermissionRequest['toolCall'], option: RequestPermissionRequest['options'][number]): string | null | undefined
  allowedModes?: readonly string[]
  file: string
  args: string[]
  env: Env
  mode: string
  meta?: Record<string, unknown>
  /** The metadata that also gives the agent a browser. */
  browserMeta?: Record<string, unknown>
  notice?: string
  /** The version of the CLI. */
  version?: string
}

export type Agent = (cli: string, bundle: string, env: Env, version?: string) => LaunchSpec
export const agents: Record<ProviderId, Agent> = { claude, codex, antigravity }

export { LaunchError } from './agents/common'
export { OutdatedClaude } from './agents/claude'
export { MissingNode } from './agents/codex'

export async function launchSpec(root: string, account: Account, adapter: ProviderAdapter, signal: AbortSignal,
  claudeSdk: () => Promise<string>) {
  if (account.provider !== adapter.id || (!account.isSystemDefault && adapter.isolationWarning?.())) throw Error('isolation')
  if (adapter.id === 'codex') await checkNode(childEnv({}))
  const cli = await adapter.detectCli(signal)
  signal.throwIfAborted()
  if (!cli || !isAbsolute(cli.path)) return
  const env: Env = {}
  if (adapter.id === 'claude') {
    checkClaude(cli.version)
    env.CHAOMAO_CLAUDE_SDK = await claudeSdk()
    signal.throwIfAborted()
  }
  await adapter.prepareHome(account)
  signal.throwIfAborted()
  const bundle = join(root, 'dist', 'agents', adapter.id + '.mjs')
  return { ...agents[adapter.id](cli.path, bundle, { ...adapter.env(account, 'process'), ...env }, cli.version), version: cli.version }
}
