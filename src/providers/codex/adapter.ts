import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { accountEnv, childEnv } from '../../core/env'
import { exec, resolveCli } from '../../core/exec'
import { accountPath, mirrorCodexConfig, prepareDirectory } from '../../core/paths'
import type { Account, ProviderAdapter, UsageSnapshot } from '../../core/types'
import { readCodex } from './appServerClient'
import { failure, parseUsage } from './usageParser'

async function ensureHome(account: Account) {
  if (account.isSystemDefault) return
  const home = account.homeDir
  if (!home) throw new Error('Thiếu thư mục Codex')
  const root = dirname(dirname(home))
  if (accountPath(root, 'codex', account.id) !== home) throw new Error('Sai thư mục Codex')
  return prepareDirectory(root, 'codex', account.id)
}

export class CodexAdapter implements ProviderAdapter {
  readonly id = 'codex'
  readonly isolation = 'isolated'
  readonly env = accountEnv

  constructor(private readonly warn: (message: string) => void,
    private readonly onEmail?: (id: string, email?: string) => void) {}

  async detectCli(signal: AbortSignal) {
    signal.throwIfAborted()
    const path = resolveCli('codex', childEnv({}))
    if (!path) return null
    const result = await exec(path, ['--version'], { env: {}, signal })
    const version = result.stdout.match(/\b\d+\.\d+\.\d+(?:-[\w.-]+)?/)?.[0]
    return result.code === 0 && version ? { path, version } : null
  }

  async prepareHome(account: Account) {
    const home = await ensureHome(account)
    if (!home) return
    try {
      await mirrorCodexConfig(join(homedir(), '.codex'), home)
    } catch {
      this.warn('Không thể sao chép config.toml. Đã giữ nguyên cấu hình tài khoản.')
    }
  }

  loginArgs() { return ['codex', 'login'] }
  launchArgs() { return ['codex'] }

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
