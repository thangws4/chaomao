import type { ProviderAdapter, ProviderId } from '../core/types'
import { CodexAdapter } from './codex/adapter'

export function createProviders(warn: (message: string) => void, onEmail: (id: string, email?: string) => void): ReadonlyMap<ProviderId, ProviderAdapter> {
  const codex = new CodexAdapter(warn, onEmail)
  return new Map([[codex.id, codex]])
}
