import type { Account, UsageSnapshot } from '../core/types'
import type { Header, Model } from './protocol'

export function header(account: Account, usage?: UsageSnapshot, email?: string, loading = false): Header {
  const signedOut = usage?.status === 'not_signed_in'
  return {
    status: usage?.status ?? (loading ? 'loading' : undefined),
    email: signedOut ? undefined : email,
    plan: signedOut ? undefined : usage?.plan ?? account.identity?.plan,
    windows: usage?.windows ?? []
  }
}

export function nextTab(ids: string[], active: string, delta: number) {
  const i = ids.indexOf(active)
  return ids[(i + delta + ids.length) % ids.length]
}

// Prefer the next surviving neighbour, then the previous one.
export function afterClose(ids: string[], active: string | undefined, removed: Set<string>) {
  const i = active ? ids.indexOf(active) : 0
  const keep = (id: string) => !removed.has(id)
  return ids.slice(i).find(keep) ?? ids.slice(0, i).reverse().find(keep)
}

export function persist(model: Model) {
  return { references: model.tabs.map(t => t.reference), active: model.tabs.findIndex(t => t.tab === model.active) }
}

export function restoreState(state: unknown, known: ReadonlyMap<string, string>) {
  const saved = state as { reference?: unknown, references?: unknown, active?: unknown } | undefined
  const refs: unknown[] = Array.isArray(saved?.references) ? saved.references : [saved?.reference]
  const index = typeof saved?.active === 'number' && Number.isSafeInteger(saved.active) ? saved.active : 0
  const ids: string[] = []
  let active = 0
  refs.forEach((key, i) => {
    const id = typeof key === 'string' && known.get(key)
    if (!id) return
    if (i <= index) active = ids.length
    ids.push(id)
  })
  return { ids, active }
}
