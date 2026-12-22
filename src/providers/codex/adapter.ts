import { homedir } from 'node:os'
import { join } from 'node:path'
import { accountEnv } from '../../core/env'
import { detectCli, ensureHome } from '../common'
import { mirrorCodexConfig } from '../../core/paths'
import type { Account, ProviderAdapter, UsageSnapshot } from '../../core/types'
import { readCodex } from './appServerClient'
import { failure, parseUsage } from './usageParser'

export class CodexAdapter implements ProviderAdapter {
  readonly id = 'codex'
  readonly isolation = 'isolated'
  readonly env = accountEnv

  constructor(private readonly warn: (message: string) => void,
    private readonly onEmail?: (id: string, email?: string) => void,
    private readonly useDaemon = () => false) {}

  detectCli(signal: AbortSignal) { return detectCli('codex', signal) }

  async prepareHome(account: Account) {
    const home = await ensureHome(account)
    if (!home) return
    try {
      await mirrorCodexConfig(join(homedir(), '.codex'), home)
    } catch {
      this.warn('Could not copy config.toml. The account configuration was kept unchanged.')
    }
  }

  loginArgs() { return ['codex', 'login'] }
  launchArgs(account: Account) {
    return account.isSystemDefault || this.useDaemon() ? ['codex'] : ['codex', '--no-daemon']
  }

  async readIdentity(account: Account, signal: AbortSignal) {
    await ensureHome(account)
    const result = await readCodex(this.env(account, 'process'), signal, 'identity')
    const identity = result.account
    if (identity?.type !== 'chatgpt') return null
    return {
      email: typeof identity.email === 'string' ? identity.email : undefined,
      plan: typeof identity.planType === 'string' ? identity.planType : undefined
    }
  }

  async fetchUsage(account: Account, signal: AbortSignal): Promise<UsageSnapshot> {
    try {
      await ensureHome(account)
      const result = await readCodex(this.env(account, 'process'), signal, 'usage')
      if (!signal.aborted) this.onEmail?.(account.id,
        result.account?.type === 'chatgpt' && typeof result.account.email === 'string' ? result.account.email : undefined)
      if (!result.limits) return {
        accountId: account.id, status: result.account ? 'unavailable' : 'not_signed_in',
        windows: [], fetchedAt: Date.now()
      }
      return parseUsage(account.id, result.limits,
        result.account?.type === 'chatgpt' ? result.account.planType : undefined)
    } catch (error) {
      if (signal.aborted) throw error
      return failure(account.id, error)
    }
  }
}
