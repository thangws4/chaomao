import { homedir } from 'node:os'
import { join } from 'node:path'
import { accountEnv } from '../../core/env'
import { exec } from '../../core/exec'
import { allowed, linkConfig } from '../../core/paths'
import type { Account, ProviderAdapter, UsageSnapshot, UsageStatus } from '../../core/types'
import { detectCli, ensureHome, safeName } from '../common'

export class ClaudeAdapter implements ProviderAdapter {
  readonly id = 'claude'
  readonly isolation = 'isolated'
  readonly env = accountEnv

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

  /** Finds out who is signed in. Claude Code reports the limits while the user chats, see LiveUsage. */
  async fetchUsage(account: Account, signal: AbortSignal): Promise<UsageSnapshot> {
    const status = (status: UsageStatus, more?: Partial<UsageSnapshot>): UsageSnapshot =>
      ({ accountId: account.id, fetchedAt: Date.now(), windows: [], status, ...more })
    try {
      const identity = await this.readIdentity(account, signal)
      return identity ? status('ok', { plan: identity.plan }) : status('not_signed_in')
    } catch (error) {
      signal.throwIfAborted()
      if (error instanceof Error && error.message === 'ENOENT') return status('cli_missing')
      return status('error', { message: 'Could not read Claude sign-in status' })
    }
  }
}
