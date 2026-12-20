import { AntigravityAdapter, type AntigravitySettings } from './antigravity/adapter'
import { ClaudeAdapter } from './claude/adapter'
import type { ProviderAdapter, ProviderId } from '../core/types'
import { CodexAdapter } from './codex/adapter'

export function createProviders(warn: (message: string) => void, onEmail: (id: string, email?: string) => void,
  shareConfig: () => boolean, settings: AntigravitySettings,
  useDaemon: () => boolean): ReadonlyMap<ProviderId, ProviderAdapter> {
  const codex = new CodexAdapter(warn, onEmail, useDaemon)
  const claude = new ClaudeAdapter(shareConfig)
  const agy = new AntigravityAdapter(settings)
  return new Map<ProviderId, ProviderAdapter>([[claude.id, claude], [codex.id, codex], [agy.id, agy]])
}
