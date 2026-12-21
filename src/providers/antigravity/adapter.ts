import { lstat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { accountEnv } from '../../core/env'
import { exec } from '../../core/exec'
import { allowed, linkConfig, unlinkSharedEntry } from '../../core/paths'
import type { Account, ProviderAdapter, UsageSnapshot } from '../../core/types'
import { detectCli, ensureHome } from '../common'
import { parseResult } from './usageParser'
import { TurnUsage, turnUsage } from './turnUsage'

export interface AntigravitySettings {
  isolatedAccounts(): boolean
  linkHomeEntries(): string[]
}

export class AntigravityAdapter implements ProviderAdapter {
  readonly id = 'antigravity'
  readonly isolation = 'isolated'
  private usage?: TurnUsage

  private systemUsage(account: Account) {
    if (!account.isSystemDefault) return
    if (this.usage?.id !== account.id) {
      this.usage?.cancel()
      this.usage = new TurnUsage(account.id)
    }
    return this.usage
  }

  env(account: Account, target: 'shell' | 'process' = 'shell') {
    const env = accountEnv(account, target)
    const usage = target === 'process' && this.systemUsage(account)
    if (usage) turnUsage.set(env, usage)
    return env
  }

  constructor(private readonly settings: AntigravitySettings) {}

  isolationWarning() {
    if (process.platform === 'win32') return 'Tài khoản agy cô lập cần lệnh env trên POSIX. Hãy chọn Antigravity · System default.'
    if (this.settings.isolatedAccounts() !== true) {
      return 'Chưa xác minh agy lưu phiên riêng khi có keyring. Tài khoản cô lập đang tắt để bảo vệ phiên hiện tại. Hãy chọn Antigravity · System default hoặc xem hướng dẫn kiểm chứng.'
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
    const usage = this.systemUsage(account)
    usage?.reading()
    try {
      const result = parseResult(accountId, await this.run(account, ['usage', '--json'], signal))
      usage?.settled(signal.aborted || result.status === 'error')
      return result
    } catch (error) {
      signal.throwIfAborted()
      const missing = error instanceof Error && error.message === 'ENOENT'
      usage?.settled(!missing)
      return { accountId, status: missing ? 'cli_missing' : 'error', windows: [], fetchedAt: Date.now(),
        message: missing ? 'Không tìm thấy agy.' : 'Không kết nối được agy.' }
    }
  }

  async beforeRemove(account: Account, signal: AbortSignal) {
    if (account.isSystemDefault) {
      this.usage?.cancel()
      this.usage = undefined
      return
    }
    if (!account.homeDir) throw new Error('Thiếu home agy')
    try { await lstat(account.homeDir) }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
      throw error
    }
    // Dọn daemon đã mở ngay cả khi người dùng vừa tắt tài khoản cô lập.
    await ensureHome(account)
    const result = await exec('agy', ['server', 'stop'], { env: this.env(account, 'process'), signal })
    if (result.code !== 0 && !/no (?:running )?server|server is not running/i.test(result.stderr + '\n' + result.stdout)) {
      throw new Error('Không dừng được máy chủ agy')
    }
  }
}
