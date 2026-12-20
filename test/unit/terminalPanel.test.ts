import { compact } from '../../webview/compact'
import { join } from 'node:path'
import { Terminal } from '@xterm/headless'
import { afterEach, expect, it, vi } from 'vitest'
import { accountEnv } from '../../src/core/env'
import { CodexAdapter } from '../../src/providers/codex/adapter'
import { batch, high, low, OutputFlow } from '../../src/terminalPanel/flow'
import { sharedServer } from '../../src/terminalPanel/processTree'
import { valid } from '../../src/terminalPanel/protocol'
import { PtyHost, shellProfile, terminalEnv } from '../../src/terminalPanel/ptyHost'
import { Session } from '../../src/terminalPanel/session'
import { account, home } from './helpers'

afterEach(() => vi.useRealTimers())

function handle() {
  let data!: (s: string) => void
  const disposable = { dispose: vi.fn() }
  return {
    pid: 42, write: vi.fn(), resize: vi.fn(), pause: vi.fn(), resume: vi.fn(), kill: vi.fn(),
    onData: (listener: typeof data) => { data = listener; return disposable },
    onExit: () => disposable, push: (s: string) => data(s)
  }
}

const shell = shellProfile('/bin/sh', { path: '/bin/bash' })
const options = { env: {}, cwd: home, cols: 80, rows: 24 }
const plain = join(home, 'node_modules', 'node-pty')
const asar = join(home, 'node_modules.asar', 'node-pty')

it.each([plain, asar])('nạp đúng JS entry %s, không require .asar.unpacked', path => {
  const pty = handle()
  const spawn = vi.fn(() => pty)
  const load = vi.fn(file => {
    if (file !== path) throw new Error()
    return { spawn }
  })
  const warn = vi.fn()
  const host = new PtyHost(home, false, warn, load)
  expect(host.spawn(shell, options)).toBe(pty)
  expect(load.mock.calls.flat()).toEqual(path === plain ? [plain] : [plain, asar])
  expect(spawn).toHaveBeenCalledWith('/bin/bash', ['-l', '-i'], { ...options, name: 'xterm-256color' })
  expect(warn).not.toHaveBeenCalled()
})

it('Remote chỉ dò module thường, thiếu binding hoặc spawn lỗi fallback một lần', () => {
  const warn = vi.fn()
  const load = vi.fn().mockImplementationOnce(() => { throw Error() }).mockReturnValueOnce({})
    .mockReturnValue({ spawn: () => { throw Error('private') } })
  const host = new PtyHost(home, true, warn, load)
  for (let i = 0; i < 3; i++) expect(host.spawn(shell, options)).toBeUndefined()
  expect(load.mock.calls.flat()).toEqual([plain, plain, plain])
  expect(warn).toHaveBeenCalledOnce()
  expect(warn.mock.calls[0][0]).not.toContain('private')
})

it('dọn handle thiếu API trước khi chuyển native', () => {
  const pty = { ...handle(), resume: undefined }
  const warn = vi.fn()
  const host = new PtyHost(home, false, warn, () => ({ spawn: () => pty }))
  expect(host.spawn(shell, options)).toBeUndefined()
  expect(pty.kill).toHaveBeenCalledOnce()
  expect(pty.kill.mock.invocationCallOrder[0]).toBeLessThan(warn.mock.invocationCallOrder[0])
})

it('gỡ biến Electron, login kế thừa và home khác cho từng lần spawn', () => {
  const base = Object.fromEntries(['ELECTRON_RUN_AS_NODE', 'ELECTRON_NO_ATTACH_CONSOLE', 'VSCODE_CWD',
    'VSCODE_IPC_HOOK', 'VSCODE_NODE_COMPILE_CACHE_DIR', 'CHROME_DESKTOP', 'GDK_BACKEND',
    'CODEX_HOME', 'CLAUDE_CONFIG_DIR', 'CLAUDE_SECURESTORAGE_CONFIG_DIR', 'OPENAI_API_KEY',
    'ANTHROPIC_AUTH_TOKEN', 'AGY_ADC_AUTH', 'TERM', 'COLORTERM', 'PATH'].map(name => [name, 'inherited']))
  const expected = { TERM: 'xterm-256color', COLORTERM: 'truecolor', PATH: 'inherited' }
  const a = account('one')
  const b = account('two', 'codex')
  expect(terminalEnv(accountEnv(a), base)).toEqual({ ...expected, CLAUDE_CONFIG_DIR: a.homeDir })
  expect(terminalEnv(accountEnv(b), base)).toEqual({ ...expected, CODEX_HOME: b.homeDir })
  expect(terminalEnv(accountEnv({ ...b, isSystemDefault: true }), base)).toEqual(expected)
  expect(base.CODEX_HOME).toBe('inherited')
  expect(new CodexAdapter(vi.fn()).launchArgs(b)).toEqual(['codex', '--no-daemon'])
  expect(new CodexAdapter(vi.fn(), undefined, () => true).launchArgs(b)).toEqual(['codex'])
})

it('loại resize sai, tab cũ và message giả mạo', () => {
  const channel = { tab: 'current', epoch: 'first' }
  const resize = { type: 'resize', cols: 80, rows: 24, ...channel }
  expect(valid(resize, channel)).toBe(true)
  for (const m of [null, [], {}, { type: 'exec' }, { type: 'input', data: 'hi', tab: 'other' },
    { type: 'input', data: 'a'.repeat(65537), ...channel }, { ...resize, rows: 257 },
    { ...resize, cols: 513 }, { ...resize, rows: -1 }, { ...resize, cols: 2.5 }, { ...resize, rows: NaN },
    { ...resize, rows: '5' }, { type: 'ack', ...channel, units: Infinity }]) {
    expect(valid(m, channel)).toBe(false)
  }
  expect(valid(resize)).toBe(false)
})

it('gom theo thời gian hoặc dung lượng, gửi ngay echo khi rảnh', () => {
  vi.useFakeTimers()
  const send = vi.fn()
  const flow = new OutputFlow(handle(), send, 80, 24, 100)
  flow.push('one')
  flow.push('two')
  vi.advanceTimersByTime(15)
  expect(send).not.toHaveBeenCalled()
  vi.advanceTimersByTime(1)
  expect(send).toHaveBeenCalledWith('onetwo')
  flow.push('x'.repeat(batch))
  expect(send).toHaveBeenCalledTimes(2)
  flow.input()
  flow.push('a')
  expect(send).toHaveBeenLastCalledWith('a')
  flow.push('drop')
  flow.dispose()
  vi.advanceTimersByTime(20)
  expect(send).toHaveBeenCalledTimes(3)
})

it('pause trên 128 Ki UTF-16, bỏ ACK quá lớn và resume chỉ dưới 32 Ki', async () => {
  const pty = handle()
  const flow = new OutputFlow(pty, vi.fn(), 80, 24, 100)
  for (let i = 0; i < high / batch; i++) flow.push('🌍'.repeat(batch / 2))
  expect(pty.pause).not.toHaveBeenCalled()
  flow.push('x')
  expect(pty.pause).toHaveBeenCalledOnce()
  flow.ack(high + 2)
  expect(flow.backlog).toBe(high + 1)
  flow.ack(high + 1 - low)
  expect(pty.resume).not.toHaveBeenCalled()
  flow.ack(1)
  await vi.waitFor(() => expect(pty.resume).toHaveBeenCalledOnce())
  flow.dispose()
})

it('replay sau tràn giữ UTF-8, SGR và mode DEC qua biên batch, reset ACK', async () => {
  const pty = handle()
  const flow = new OutputFlow(pty, vi.fn(), 30, 3, 2)
  flow.push('evict\r\n' + 'row\r\n'.repeat(12) + '\x1b[38;2;10;')
  flow.flush()
  flow.push('200;30m界🌍\x1b[?200')
  flow.flush()
  flow.push('4h\x1b[?1h\x1b[?1002h\x1b[?1006h\x1b[?25l\x1b[?1049hALT')
  const snapshot = await new Promise<string>(resolve => flow.restore(resolve))
  expect(snapshot).not.toMatch(/evict|\ufffd/)
  expect(snapshot).toContain('界🌍')
  expect(snapshot).toContain('\x1b[?25l')
  expect(snapshot).toContain('\x1b[?1006h')
  const term = new Terminal({ cols: 30, rows: 3, scrollback: 2, allowProposedApi: true })
  await new Promise<void>(resolve => term.write(snapshot, resolve))
  expect(term.modes).toMatchObject({ applicationCursorKeysMode: true, bracketedPasteMode: true, mouseTrackingMode: 'drag' })
  expect(term.buffer.active.type).toBe('alternate')
  expect(term.buffer.normal.getLine(4)?.getCell(0)?.getFgColor()).toBe(0x0ac81e)
  expect(flow.backlog).toBe(0)
  expect(pty.resume).toHaveBeenCalledOnce()
  term.dispose()
  flow.dispose()
})

it('cắt đuôi ASCII theo dòng, không làm mất dữ liệu mới sau khi reload', async () => {
  const flow = new OutputFlow(handle(), vi.fn(), 20, 2, 2)
  for (let i = 0; i < 8; i++) flow.push(('old' + i + '\r\n').repeat(8192))
  flow.push('\x1b[31mNEW')
  const snapshot = await new Promise<string>(resolve => flow.restore(resolve))
  expect(snapshot).toContain('old7')
  expect(snapshot).toContain('NEW')
  expect(snapshot).not.toContain('old6')
  flow.dispose()
})

it('sau reload không launch hai lần, input của webview cũ không vào phiên mới', async () => {
  const pty = handle()
  const post = vi.fn()
  const ended = vi.fn()
  const session = new Session('local', pty, 'test', "'cli'", 100, 'dom', post, vi.fn(), ended)
  session.attach()
  await vi.waitFor(() => expect(post).toHaveBeenCalledOnce())
  const old = session.active!
  session.receive({ type: 'resize', ...old, rows: 30, cols: 90 })
  for (const ch of '\x1b]633;D;42\x07') pty.push(ch)
  expect(ended).toHaveBeenCalledWith(42)
  session.attach()
  const tab = session.active!
  session.receive({ type: 'resize', ...tab, rows: 30, cols: 90 })
  session.receive({ type: 'input', ...old, data: 'wrong' })
  session.receive({ type: 'input', ...tab, data: 'ok' })
  expect(pty.write.mock.calls.flat()).toEqual(["'cli'\r", 'ok'])
})

it('phân biệt daemon Codex dùng chung với CLI và app-server trực tiếp', () => {
  expect(sharedServer(['codex', 'app-server', '--listen', 'unix://', '--managed-daemon'])).toBe(true)
  expect(sharedServer(['codex', 'app-server', 'daemon', 'pid-update-loop'])).toBe(true)
  expect(sharedServer(['codex', 'app-server'])).toBe(false)
  expect(sharedServer(['codex', '--no-daemon'])).toBe(false)
})

it('timer giữa hai nửa surrogate không tạo ký tự thay thế khi gửi UTF-8', () => {
  vi.useFakeTimers()
  const sent: string[] = []
  const flow = new OutputFlow(handle(), s => sent.push(Buffer.from(s).toString()), 30, 3, 2)
  flow.push('a')
  flow.push('\ud83c')
  vi.advanceTimersByTime(16)
  flow.push('\udf0d')
  vi.advanceTimersByTime(16)
  expect(sent.join('')).toBe('a🌍')
  flow.dispose()
})

it('snapshot khi vừa tràn toàn dòng ASCII vẫn có đuôi dù không có CSI tiếp theo', async () => {
  const flow = new OutputFlow(handle(), vi.fn(), 20, 2, 2)
  flow.push('a\r\n'.repeat(12000))
  flow.push('b\r\n'.repeat(12000))
  const old = vi.fn()
  flow.restore(old)
  const snapshot = await new Promise<string>(resolve => flow.restore(resolve))
  expect(old).not.toHaveBeenCalled()
  expect(snapshot).toContain('b')
  expect(snapshot).not.toContain('a')
  flow.dispose()
})

it('không loại byte kết thúc SGR nằm ở đầu khối ASCII đã cuộn ra ngoài', async () => {
  const flow = new OutputFlow(handle(), vi.fn(), 20, 2, 2)
  flow.push('\x1b[31')
  flow.flush()
  flow.ack(4)
  await vi.waitFor(() => expect(flow.backlog).toBe(0))
  flow.push('m' + 'x\r\n'.repeat(12000))
  flow.push('y\r\n'.repeat(12000))
  const snapshot = await new Promise<string>(resolve => flow.restore(resolve))
  expect(snapshot).toContain('\x1b[31m')
  expect(snapshot).toContain('y')
  flow.dispose()
})

it('ẩn tab đang pause hủy ACK và replay cũ, tiếp tục ghi vào headless', async () => {
  const pty = handle(), send = vi.fn(), stale = vi.fn()
  const flow = new OutputFlow(pty, send, 30, 3, 2)
  flow.push('x\r\n'.repeat(50000))
  expect(pty.pause).toHaveBeenCalled()
  flow.restore(stale)
  flow.detach()
  flow.push('hidden\r\n'.repeat(20000))
  await vi.waitFor(() => expect(flow.backlog).toBe(0))
  expect(pty.resume).toHaveBeenCalled()
  expect(send).toHaveBeenCalledOnce()
  const snapshot = await new Promise<string>(resolve => flow.restore(resolve))
  expect(stale).not.toHaveBeenCalled()
  expect(snapshot).toContain('hidden')
  flow.dispose()
})

it('gom dòng lặp chỉ bỏ dòng ngoài scrollback, giữ echo, dòng dở và ký tự điều khiển', async () => {
  const data = 'partial\r\n' + 'x\r\n'.repeat(20000) + 'Z\r\n' + 'y\r\n'.repeat(10000) + 'end'
  const shortened = compact(data, 30)
  expect(shortened.length).toBeLessThan(200)
  expect(shortened).toContain('Z')
  expect(compact(data + '\x1b[2J', 30)).toBe(data + '\x1b[2J')
  expect(compact(data, 40000)).toBe(data)
  async function render(text: string) {
    const term = new Terminal({ cols: 20, rows: 10, scrollback: 20, allowProposedApi: true })
    await new Promise<void>(resolve => term.write('prefix' + text, resolve))
    const b = term.buffer.active
    const screen = [b.cursorX, b.cursorY, ...Array.from({ length: b.length }, (_, i) => b.getLine(i)?.translateToString())]
    term.dispose()
    return screen
  }
  expect(await render(shortened)).toEqual(await render(data))
})

it('trở về shell sau replay alt screen khôi phục đủ lịch sử và chỉ gắn lại một lần', async () => {
  const flow = new OutputFlow(handle(), vi.fn(), 80, 24, 2000)
  flow.push(('a'.repeat(70) + '\r\n').repeat(1500) + '\x1b[?1049h\x1b[?2004hALT')
  const restore = () => new Promise<string>(resolve => flow.restore(resolve))
  const normal = vi.fn()
  const alt = await new Promise<string>(resolve => flow.restore(resolve, normal))
  expect(alt).toContain('ALT')
  expect(alt).toContain('\x1b[?2004h')
  expect(alt.length).toBeLessThan(4096)
  flow.push('\x1b[?1049lSHELL')
  await vi.waitFor(() => expect(normal).toHaveBeenCalledOnce())
  const full = await restore()
  expect(full.match(/a{70}/g)).toHaveLength(1500)
  expect(full).toContain('SHELL')
  flow.dispose()
})

it('chốt cả dữ liệu cuối chưa gửi khi shell thoát, không hồi sinh kênh ACK', async () => {
  const send = vi.fn()
  const flow = new OutputFlow(handle(), send, 40, 5, 10)
  flow.push('LAST OUTPUT')
  const screen = await new Promise<string>(resolve => flow.finish(resolve))
  expect(screen).toContain('LAST OUTPUT')
  expect(send).not.toHaveBeenCalled()
})
