import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, vi } from 'vitest'
import type { State } from '../../src/core/accountStore'
import type { Account, ProviderId } from '../../src/core/types'

// The temporary folder of macOS is a link.
export const home = realpathSync(mkdtempSync(join(tmpdir(), 'agent-test-')))
/** The stored text without the temporary folder, which macOS keeps in /private. */
export const stored = (value: unknown) => JSON.stringify(value).replaceAll(home, '')
vi.stubEnv('HOME', home)
vi.stubEnv('USERPROFILE', home)
for (const name of ['CLAUDE_CONFIG_DIR', 'CLAUDE_SECURESTORAGE_CONFIG_DIR', 'CODEX_HOME',
  'XDG_CONFIG_HOME', 'XDG_STATE_HOME', 'XDG_DATA_HOME', 'XDG_CACHE_HOME', 'DBUS_SESSION_BUS_ADDRESS']) {
  vi.stubEnv(name, undefined)
}
afterAll(() => {
  vi.unstubAllEnvs()
  rmSync(home, { force: true, recursive: true })
})

export class Memory implements State {
  data = new Map<string, unknown>()
  get<T>(key: string) { return structuredClone(this.data.get(key)) as T | undefined }
  async update(key: string, value: unknown) { this.data.set(key, structuredClone(value)) }
}

export function account(id = 'a', provider: ProviderId = 'claude'): Account {
  return { id, provider, isSystemDefault: false, createdAt: 1, label: 'label', order: 0, homeDir: join(home, id) }
}
