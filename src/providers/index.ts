import { AntigravityAdapter, type AntigravitySettings } from './antigravity/adapter'
import { ClaudeAdapter } from './claude/adapter'
import type { ProviderAdapter, ProviderId } from '../core/types'
import { CodexAdapter } from './codex/adapter'

export function createProviders(warn: (message: string) => void, onEmail: (id: string, email?: string) => void,
  shareConfig: () => boolean, settings: AntigravitySettings): ReadonlyMap<ProviderId, ProviderAdapter> {
  const codex = new CodexAdapter(warn, onEmail)
  const claude = new ClaudeAdapter(shareConfig)
  const agy = new AntigravityAdapter(settings)
  return new Map<ProviderId, ProviderAdapter>([[codex.id, codex], [claude.id, claude], [agy.id, agy]])
}
