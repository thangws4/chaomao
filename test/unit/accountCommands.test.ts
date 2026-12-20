import { Log } from '../../src/core/log'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { mkdir, symlink } from 'node:fs/promises'
import { expect, it, vi } from 'vitest'
import { SessionManager } from '../../src/terminalPanel/sessionManager'
import { PtyHost } from '../../src/terminalPanel/ptyHost'
import type { Uri, Terminal } from 'vscode'
import { accountCommands } from '../../src/accountCommands'
import { AccountStore } from '../../src/core/accountStore'
import { removeAccountHome } from '../../src/core/paths'
import { TerminalManager } from '../../src/core/terminalManager'
import { UsageService } from '../../src/core/usageService'
import { AntigravityAdapter } from '../../src/providers/antigravity/adapter'
import { CodexAdapter } from '../../src/providers/codex/adapter'
import { Memory, home } from './helpers'

const ui = vi.hoisted(() => ({
  showQuickPick: vi.fn(), showInputBox: vi.fn(), showWarningMessage: vi.fn(), showErrorMessage: vi.fn()
}))
vi.mock('vscode', () => ({ env: { shell: '/bin/bash' }, workspace: {
  getConfiguration: () => ({ get: (_name: string, value: unknown) => value })
}, window: ui, l10n: { t: (value: string) => value } }))

async function setup(cancelIdentity = async () => {}) {
  const state = new Memory()
  const store = await AccountStore.open(state, home)
  const adapter = new CodexAdapter(vi.fn())
  vi.spyOn(adapter, 'detectCli').mockResolvedValue({ path: 'codex', version: '0.179.0' })
  const usage = new UsageService({
    state, accounts: () => store.list(), focused: false, enabled: () => true,
    intervalMinutes: () => 10, fetch: async a => ({
      accountId: a.id, status: 'not_signed_in', windows: [], fetchedAt: Date.now()
    })
  })
  const commands: string[][] = []
  let close!: (t: Terminal) => void
  const manager = new TerminalManager<Terminal>({
    shell: () => 'bash', reuse: () => true, column: () => 2,
    onClose: cb => { close = cb; return { dispose() {} } },
    onIntegration: () => ({ dispose() {} }), onEnd: () => ({ dispose() {} }),
    create(name, env) {
      const terminal = {
        name, env, show: vi.fn(), dispose: vi.fn(),
        shellIntegration: { executeCommand: (cmd: string, argv: string[]) => commands.push([cmd, ...argv]) }
      }
      return terminal as unknown as Terminal
    }
  }, vi.fn(), vi.fn())
  const agy = new AntigravityAdapter({ isolatedAccounts: () => false, linkHomeEntries: () => [] })
  const guide = vi.fn()
  const panel = { open: vi.fn(async () => false), close: vi.fn(async () => {}) }
  const run = accountCommands({
    panel,
    store, root: home, manager, usage, signal: new AbortController().signal, removing: new Set(),
    providers: new Map<'codex' | 'antigravity', CodexAdapter | AntigravityAdapter>([
      ['codex', adapter], ['antigravity', agy]
    ]),
    cancelIdentity, onRemoved: vi.fn(), log: new Log({ appendLine: vi.fn(), dispose: vi.fn() }),
    refreshIdentity: vi.fn(), showGuide: guide, onCliDetected: vi.fn()
  })
  return { run, store, manager, panel, commands, usage, guide, agy, close: (t: Terminal) => close(t) }
}

it('tạo home riêng và mở login, mở CLI riêng, đợi terminal đóng rồi mới xóa home', async () => {
  const { run, store, manager, commands, usage, close } = await setup()
  ui.showQuickPick.mockImplementationOnce(options => options[0])
  ui.showInputBox.mockResolvedValueOnce('work')
  await run('addAccount')
  const [a] = store.list()
  expect(existsSync(a.homeDir!)).toBe(true)
  await run('openTerminal', a.id)
  await run('openTerminal', a.id)
  expect(commands).toEqual([['codex', 'login'], ['codex', '--no-daemon']])
  await run('refresh', a.id)
  expect(usage.get(a.id)?.status).toBe('not_signed_in')
  ui.showWarningMessage.mockImplementationOnce((...args) => args.at(-1))
  const removing = run('remove', a.id)
  const tabs = manager.terminals(a.id)
  await vi.waitFor(() => expect(tabs[1].dispose).toHaveBeenCalled())
  close(tabs[0])
  expect(existsSync(a.homeDir!)).toBe(true)
  close(tabs[1])
  await removing
  expect(existsSync(a.homeDir!)).toBe(false)
  expect(store.list()).toEqual([])
  manager.dispose()
  usage.dispose()
})

it('System default không mở login khi thêm, không có tùy chọn xóa home, hủy thì giữ metadata', async () => {
  const { run, store, manager, commands, usage } = await setup()
  ui.showQuickPick.mockImplementationOnce(options => options[1])
  ui.showInputBox.mockResolvedValueOnce('system')
  await run('addAccount')
  const [a] = store.list()
  expect(commands).toHaveLength(0)
  expect(usage.get(a.id)?.status).toBe('not_signed_in')
  await run('remove', a.id)
  expect(ui.showWarningMessage.mock.lastCall).toHaveLength(3)
  expect(store.list()).toHaveLength(1)
  await expect(removeAccountHome(home, a)).rejects.toThrow()
  ui.showWarningMessage.mockImplementationOnce((...args) => args[2])
  await run('remove', a.id)
  expect(store.list()).toEqual([])
  manager.dispose()
  usage.dispose()
})

it.skipIf(process.platform === 'win32')('từ chối xóa home qua symlink ở thư mục provider', async () => {
  const root = join(home, 'guard')
  const store = await AccountStore.open(new Memory(), root)
  const a = await store.add('codex', 'work')
  await mkdir(root)
  await mkdir(join(home, a.id))
  await symlink(home, join(root, 'codex'))
  await expect(removeAccountHome(root, a)).rejects.toThrow()
  expect(existsSync(join(home, a.id))).toBe(true)
})

it('không xóa khi tiến trình đọc danh tính vẫn giữ home sau 3 giây', async () => {
  const { run, store, manager, usage } = await setup(() => new Promise<void>(() => {}))
  const a = await store.add('codex', 'locked')
  await mkdir(a.homeDir!, { recursive: true })
  ui.showWarningMessage.mockImplementationOnce((...args) => args.at(-1))
  vi.useFakeTimers()
  try {
    const pending = run('remove', a.id)
    await vi.advanceTimersByTimeAsync(3000)
    await pending
    expect(ui.showErrorMessage).toHaveBeenCalledWith(expect.stringContaining('bị khóa'))
    expect(existsSync(a.homeDir!)).toBe(true)
    expect(store.list()).toHaveLength(1)
  } finally {
    manager.dispose()
    usage.dispose()
    vi.useRealTimers()
  }
})

it('M2 tắt mở hướng dẫn thay vì tạo account, vẫn thêm được System default', async () => {
  const { run, store, manager, usage, guide } = await setup()
  ui.showQuickPick.mockImplementationOnce(options => options[2])
  ui.showWarningMessage.mockImplementationOnce((_warning, open) => open)
  await run('addAccount')
  expect(guide).toHaveBeenCalledOnce()
  expect(store.list()).toHaveLength(0)
  ui.showQuickPick.mockImplementationOnce(options => options[3])
  ui.showInputBox.mockResolvedValueOnce('system')
  await run('addAccount')
  expect(store.list()).toMatchObject([{ provider: 'antigravity', isSystemDefault: true }])
  manager.dispose()
  usage.dispose()
})

it('dừng daemon trước khi xóa, giữ account và home nếu stop lỗi', async () => {
  const { run, store, manager, usage, agy } = await setup()
  const a = await store.add('antigravity', 'private')
  await mkdir(a.homeDir!, { recursive: true })
  const stop = vi.spyOn(agy, 'beforeRemove').mockRejectedValueOnce(new Error('stop failed'))
    .mockImplementationOnce(async () => { expect(existsSync(a.homeDir!)).toBe(true) })
  for (const kept of [true, false]) {
    ui.showWarningMessage.mockImplementationOnce((...args) => args.at(-1))
    await run('remove', a.id)
    expect(existsSync(a.homeDir!)).toBe(kept)
    expect(!!store.get(a.id)).toBe(kept)
  }
  expect(stop).toHaveBeenCalledTimes(2)
  manager.dispose()
  usage.dispose()
})

it('thiếu agy vẫn gỡ khỏi danh sách sau xác nhận riêng, giữ home', async () => {
  const { run, store, manager, usage, agy } = await setup()
  const a = await store.add('antigravity', 'private')
  await mkdir(a.homeDir!, { recursive: true })
  vi.spyOn(agy, 'beforeRemove').mockRejectedValue(new Error('ENOENT'))
  for (const confirm of [false, true]) {
    ui.showWarningMessage.mockImplementationOnce((...args) => args[2])
      .mockImplementationOnce((...args) => confirm ? args[2] : undefined)
    await run('remove', a.id)
    expect(!!store.get(a.id)).toBe(!confirm)
    expect(existsSync(a.homeDir!)).toBe(true)
  }
  manager.dispose()
  usage.dispose()
})

it('đổi tên loại ký tự điều khiển và không thay đổi home, Shift mở thêm terminal', async () => {
  const { run, store, manager, usage } = await setup()
  const a = await store.add('codex', 'old')
  ui.showInputBox.mockImplementationOnce(input => {
    expect(input.validateInput('bad\nlabel')).toBeTruthy()
    return 'new'
  })
  await run('rename', a.id)
  expect(store.get(a.id)).toMatchObject({ label: 'new', homeDir: a.homeDir })
  await run('openTerminal', a.id)
  await run('openTerminal', a.id, true)
  expect(manager.terminals(a.id)).toHaveLength(2)
  manager.dispose()
  usage.dispose()
})

it('panel nhận phiên thì không mở native, fallback tạo đúng một terminal cô lập', async () => {
  const { run, store, panel, commands, manager, usage } = await setup()
  const a = await store.add('codex', 'work')
  panel.open.mockResolvedValueOnce(true)
  await run('openTerminal', a.id)
  expect(commands).toHaveLength(0)
  await run('openTerminal', a.id)
  expect(commands).toEqual([['codex', '--no-daemon']])
  expect(manager.terminals(a.id)[0]).toMatchObject({ env: { CODEX_HOME: a.homeDir, CLAUDE_CONFIG_DIR: null } })
  manager.dispose()
  usage.dispose()
})

it('lỗi nạp node-pty thực sự chuyển sang native đúng cwd, cờ và env của tài khoản', async () => {
  const { run, store, manager, panel, commands, usage } = await setup()
  const a = await store.add('codex', 'Test', false)
  const warn = vi.fn(), load = vi.fn(() => { throw new Error('unavailable') })
  const sessions = new SessionManager({} as Uri, {
    account: id => store.get(id), header: () => ({ windows: [] }), focus: vi.fn(), refresh: vi.fn(),
    launch: vi.fn(), remember: vi.fn(), collapsed: () => false
  }, new PtyHost(home, false, warn, load))
  Object.assign(panel, { open: sessions.open.bind(sessions) })
  const native = vi.spyOn(manager, 'open')
  await run('openTerminal', a.id, true, { cwd: home })
  expect(load).toHaveBeenCalledTimes(2)
  expect(warn).toHaveBeenCalledOnce()
  expect(native.mock.calls[0][2]?.cwd).toBe(home)
  expect(commands).toEqual([['codex', '--no-daemon']])
  expect(manager.terminals(a.id)[0]).toMatchObject({ env: { CODEX_HOME: a.homeDir } })
  await sessions.dispose()
  manager.dispose()
  usage.dispose()
})
