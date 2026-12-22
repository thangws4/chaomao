import { dirname } from 'node:path'
import { childEnv } from '../core/env'
import { exec, resolveCli } from '../core/exec'
import { accountPath, prepareDirectory } from '../core/paths'
import type { Account } from '../core/types'
import { redact } from '../core/log'

export async function detectCli(file: string, signal: AbortSignal) {
  signal.throwIfAborted()
  const path = resolveCli(file, childEnv({}))
  if (!path) return null
  const result = await exec(path, ['--version'], { env: {}, signal })
  const version = result.stdout.match(/\b\d+\.\d+\.\d+(?:-[\w.-]+)?/)?.[0]
  return result.code === 0 && version ? { path, version } : null
}

export async function ensureHome(account: Account) {
  if (account.isSystemDefault) return
  const { homeDir: home, provider, id } = account
  if (!home) throw new Error('Missing account folder')
  const root = dirname(dirname(home))
  if (accountPath(root, provider, id) !== home) throw new Error('Invalid account folder')
  return prepareDirectory(root, provider, id)
}

export function safeName(value: unknown) {
  if (typeof value === 'string' && /^[\p{L}\d_ .()+-]{1,80}$/u.test(value) &&
      !/^[\da-f]{16,}$/i.test(value) && redact(value) === value) return value.trim() || undefined
}

export function isoReset(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value)) return
  const ms = Date.parse(value)
  return ms > 0 ? ms : undefined
}
