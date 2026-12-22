import { lstat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { accountEnv } from '../../core/env'
import { exec } from '../../core/exec'
import { allowed, linkConfig, unlinkSharedEntry } from '../../core/paths'
import type { Account, ProviderAdapter, UsageSnapshot } from '../../core/types'
import { detectCli, ensureHome } from '../common'
import { parseResult } from './usageParser'

export interface AntigravitySettings {
  isolatedAccounts(): boolean
  linkHomeEntries(): string[]
}

export class AntigravityAdapter implements ProviderAdapter {
  readonly id = 'antigravity'
  readonly isolation = 'isolated'

  env(account: Account, target: 'shell' | 'process' = 'shell') {
    return accountEnv(account, target)
  }

  constructor(private readonly settings: AntigravitySettings) {}

  isolationWarning() {
    if (process.platform === 'win32') return 'Isolated agy accounts require the POSIX env command. Choose Antigravity · System default.'
    if (this.settings.isolatedAccounts() !== true) {
      return 'agy session isolation with a keyring has not been verified. Isolated accounts are disabled to protect your current session. Choose Antigravity · System default or open the verification guide.'
    }
  }

  private check(account: Account) {
    const warning = !account.isSystemDefault && this.isolationWarning()
    if (warning) throw new Error(warning)
  }

  detectCli(signal: AbortSignal) { return detectCli('agy', signal) }

  async prepareHome(account: Account) {
    this.check(account)
    const home = await ensureHome(account)
    if (!home) return
    const entries = this.settings.linkHomeEntries()
    for (const entry of allowed.antigravity) {
      if (Array.isArray(entries) && entries.includes(entry)) await linkConfig('antigravity', homedir(), home, entry)
      else await unlinkSharedEntry(home, entry)
    }
  }

  launchArgs(account: Account) {
    this.check(account)
    if (account.isSystemDefault) return ['agy']
    const assignments = Object.entries(this.env(account, 'process')).flatMap(([key, value]) =>
      value === null ? [] : [key + '=' + value])
    return ['env', ...assignments, 'agy']
  }

  loginArgs(account: Account) { return [...this.launchArgs(account), 'login'] }

  private async run(account: Account, args: string[], signal: AbortSignal) {
    this.check(account)
    await ensureHome(account)
    this.check(account)
    return exec('agy', args, { env: this.env(account, 'process'), signal, timeoutMs: 15_000 })
  }

  async readIdentity(account: Account, signal: AbortSignal) {
    // --status chỉ cho biết có phiên, không trả email hay gói dịch vụ.
    const { code } = await this.run(account, ['login', '--status'], signal)
    return code === 0 ? {} : null
  }

  async fetchUsage(account: Account, signal: AbortSignal): Promise<UsageSnapshot> {
    const accountId = account.id
    const warning = !account.isSystemDefault && this.isolationWarning()
    if (warning) return { accountId, status: 'unavailable', message: warning, windows: [], fetchedAt: Date.now() }
    try {
      return parseResult(accountId, await this.run(account, ['usage', '--json'], signal))
    } catch (error) {
      signal.throwIfAborted()
      const missing = error instanceof Error && error.message === 'ENOENT'
      return { accountId, status: missing ? 'cli_missing' : 'error', windows: [], fetchedAt: Date.now(),
        message: missing ? 'Could not find agy.' : 'Could not connect to agy.' }
    }
  }

  async beforeRemove(account: Account, signal: AbortSignal) {
    if (account.isSystemDefault) return
    if (!account.homeDir) throw new Error('Missing agy home folder')
    try { await lstat(account.homeDir) }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
      throw error
    }
    // Dọn daemon đã mở ngay cả khi người dùng vừa tắt tài khoản cô lập.
    await ensureHome(account)
    const result = await exec('agy', ['server', 'stop'], { env: this.env(account, 'process'), signal })
    if (result.code !== 0 && !/no (?:running )?server|server is not running/i.test(result.stderr + '\n' + result.stdout)) {
      throw new Error('Could not stop the agy server')
    }
  }
}
