import { homedir } from 'node:os'
import { join } from 'node:path'
import { accountEnv } from '../../core/env'
import { exec } from '../../core/exec'
import { allowed, linkConfig } from '../../core/paths'
import type { Account, ProviderAdapter, UsageSnapshot, UsageStatus } from '../../core/types'
import { detectCli, ensureHome, safeName } from '../common'
import { readCredentials } from './credentials'
import { parseUsage } from './usageParser'

function retryDelay(header: string | null) {
  if (!header) return
  const ms = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - Date.now()
  return Number.isFinite(ms) && ms > 0 ? ms : undefined
}

export class ClaudeAdapter implements ProviderAdapter {
  readonly id = 'claude'
  readonly isolation = 'isolated'
  readonly env = accountEnv
  private readonly rejected = new Map<string, string>()

  constructor(private readonly shareConfig: () => boolean) {}

  detectCli(signal: AbortSignal) { return detectCli('claude', signal) }
  loginArgs() { return ['claude', 'auth', 'login'] }
  launchArgs() { return ['claude'] }

  async prepareHome(account: Account) {
    const home = await ensureHome(account)
    if (!home || !this.shareConfig()) return
    for (const entry of allowed.claude) await linkConfig('claude', join(homedir(), '.claude'), home, entry)
  }

  async readIdentity(account: Account, signal: AbortSignal) {
    await ensureHome(account)
    const { stdout, code } = await exec('claude', ['auth', 'status'], { env: this.env(account, 'process'), signal })
    try {
      const status = JSON.parse(stdout)
      if (status?.loggedIn === false && (code === 1 || code === 0)) return null
      if (code !== 0 || status?.loggedIn !== true) throw new Error()
      return { email: typeof status.email === 'string' ? status.email : undefined,
        plan: safeName(status.planTier) ?? safeName(status.subscriptionType) }
    } catch { throw new Error('Could not read Claude sign-in status') }
  }

  async fetchUsage(account: Account, signal: AbortSignal, manual = false): Promise<UsageSnapshot> {
    const accountId = account.id
    const status = (status: UsageStatus, message?: string): UsageSnapshot =>
      ({ accountId, fetchedAt: Date.now(), windows: [], status, message })
    const expired = () => status('token_expired', 'Your Claude session expired. Open a terminal to refresh it.')
    try {
      const dir = await ensureHome(account)
      const credential = await readCredentials(dir, signal)
      if (!credential) {
        this.rejected.delete(accountId)
        return status('not_signed_in')
      }
      const { expiresAt, version, accessToken, plan } = credential
      if (expiresAt <= Date.now() || (!manual && this.rejected.get(accountId) === version)) return expired()
      const response = await fetch('https://api.anthropic.com/api/oauth/usage', {
        method: 'GET', redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
        headers: { Authorization: 'Bearer ' + accessToken, 'anthropic-beta': 'oauth-2025-04-20',
          'User-Agent': 'claude-code/2.1.337 (Agent Accounts)' }
      })
      if (response.status !== 200) {
        void response.body?.cancel().catch(() => {})
        if (response.status === 401) {
          this.rejected.set(accountId, version)
          return expired()
        }
        return { ...status('error', 'Claude HTTP ' + response.status),
          retryAfterMs: response.status === 429 ? retryDelay(response.headers.get('Retry-After')) : undefined }
      }
      this.rejected.delete(accountId)
      const body = await response.json().catch(error => {
        if (!(error instanceof SyntaxError)) throw error
      })
      return { ...parseUsage(accountId, body), plan }
    } catch {
      signal.throwIfAborted()
      return status('error', 'Could not read Claude usage. Check your credentials and network connection.')
    }
  }
}
