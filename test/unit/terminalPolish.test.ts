import { mkdtemp, realpath, rm, symlink, writeFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Terminal } from '@xterm/headless'
import { expect, it } from 'vitest'
import manifest from '../../package.json'
import { externalUrl, fileLinks, passthrough } from '../../src/terminalPanel/links'
import { quoteDrop, resolveLink, selectionText } from '../../src/terminalPanel/paths'
import { safeSkip } from '../../src/terminalPanel/protocol'
import { Replay } from '../../src/terminalPanel/replay'

it('liên kết dùng offset UTF-16, hỗ trợ Windows và tách dấu câu', () => {
  const text = '🌍 (src/đọc.ts:12:4) C:\\src\\run.ts:7, /tmp/b:2'
  const found = fileLinks(text)
  expect(found.map(m => text.slice(m.start, m.end))).toEqual(['src/đọc.ts:12:4', 'C:\\src\\run.ts:7', '/tmp/b:2'])
  expect(found.map(m => [m.line, m.column])).toEqual([[12,4], [7,1], [2,1]])
  expect(fileLinks('a.ts:0 b:1:0 https://example.test:8080')).toEqual([])
  expect(fileLinks('"src/my file.ts":2:9')[0]).toMatchObject({ path: 'src/my file.ts', line: 2, column: 9 })
  expect(externalUrl('https://example.test/a?b=1')).toBe('https://example.test/a?b=1')
  for (const url of ['command:foo', 'file:///tmp', 'javascript:alert(1)', 'https://x@y/', 'https://a\nb']) {
    expect(externalUrl(url)).toBeUndefined()
  }
})

it('kiểm tra cả đường dẫn chuẩn và đích symlink, không chấp nhận tiền tố trùng', async () => {
  const root = await mkdtemp(join(tmpdir(), 't3-links-'))
  try {
    const cwd = join(root, 'work'), other = join(root, 'work2')
    for (const dir of [cwd, other]) {
      await mkdir(dir)
      await writeFile(join(dir, 'x'), 'ok')
    }
    expect(await resolveLink('x:3:2', cwd, [])).toEqual({ path: await realpath(join(cwd, 'x')), line: 2, column: 1 })
    expect(await resolveLink('../work2/x:1', cwd, [])).toBeUndefined()
    expect(await resolveLink(join(other, 'x:1'), cwd, [other])).toMatchObject({ line: 0 })
    await symlink(other, join(cwd, 'out'), 'junction')
    expect(await resolveLink('out/x:1', cwd, [])).toBeUndefined()
  } finally { await rm(root, { recursive: true, force: true }) }
})

it('drop giữ dấu nháy và không biến đường dẫn thành lệnh PowerShell', () => {
  const file = join(tmpdir(), "it's $(echo ok)")
  expect(quoteDrop([file], 'posix')).toBe("'" + file.replace("'", "'\\''") + "'")
  expect(quoteDrop([file], 'powershell')).toBe("'" + file.replace("'", "''") + "'")
  expect(() => quoteDrop([file + '\r'], 'fish')).toThrow()
  expect(() => quoteDrop([file + '%x%'], 'cmd')).toThrow()
  expect(() => quoteDrop(['relative'], 'posix')).toThrow()
})

it('Alt+K bỏ dòng cuối nếu cột 0, không gửi Enter hoặc ký tự điều khiển', () => {
  const cwd = tmpdir(), file = join(cwd, 'x.ts')
  expect(selectionText('claude', file, cwd, 2, 7, 0)).toBe('@x.ts#L3-7')
  expect(selectionText('codex', file, cwd, 2, 7, 1)).toBe('x.ts:3-8')
  expect(selectionText('antigravity', file, cwd, 0, 0, 2)).toBe('x.ts:1-1')
  expect(() => selectionText('claude', file + '\n', cwd, 0, 0, 2)).toThrow()
})

it.each([
  ['US', 'p', 'KeyP', true],
  ['US', 'z', 'KeyZ', false],
  ['AZERTY', 'z', 'KeyW', false],
  ['Dvorak', 'l', 'KeyP', false],
  ['Dvorak', 'x', 'KeyB', false],
  ['Dvorak', 'p', 'KeyR', true],
  ['Cyrillic', 'з', 'KeyP', true]
] as const)('%s Ctrl+%s (%s) chuyển cho VS Code theo mặc định = %s', (_, key, code, expected) => {
  const keys = manifest.contributes.configuration.properties['agentAccounts.terminal.passthroughKeys'].default
  const event = { key, code, ctrlKey: true, altKey: false, metaKey: false, shiftKey: false }
  expect(passthrough(event, keys, false)).toBe(expected)
})

it('chuyển đúng tổ hợp, giữ Ctrl+C, Ctrl+Shift+B và phím tuỳ chỉnh', () => {
  const keys = ['ctrlcmd+b', 'CtrlCmd+Shift+P', 'Alt+x']
  const ctrl = { key: 'b', ctrlKey: true, altKey: false, metaKey: false, shiftKey: false }
  expect(passthrough({ ...ctrl, key: '~', code: 'Backquote', shiftKey: true }, ['ctrl+shift+`'], false)).toBe(true)
  expect(passthrough({ ...ctrl, key: '%', code: 'Digit5', shiftKey: true }, ['ctrl+shift+5'], false)).toBe(true)
  expect(passthrough({ ...ctrl, key: '≈', code: 'KeyX', ctrlKey: false, altKey: true }, keys, true)).toBe(true)
  expect(passthrough(ctrl, keys, false)).toBe(true)
  expect(passthrough(ctrl, keys, true)).toBe(false)
  expect(passthrough({ ...ctrl, key: 'c' }, keys, false)).toBe(false)
  expect(passthrough({ ...ctrl, key: 'B', shiftKey: true }, keys, false)).toBe(false)
  expect(passthrough({ ...ctrl, key: 'P', ctrlKey: false, metaKey: true, shiftKey: true }, keys, true)).toBe(true)
  expect(passthrough({ ...ctrl, key: 'x', altKey: true, ctrlKey: false }, keys, false)).toBe(true)
})

const write = (term: Replay | Terminal, data: string) => new Promise<void>(done => term.write(data, done))

it('replay giữ kiểu con trỏ, blink, lề và vị trí, DECSTR xóa lề và hiện con trỏ', async () => {
  const replay = new Replay(20, 8, 10)
  const term = new Terminal({ allowProposedApi: true, cols: 20, rows: 8 })
  try {
    await write(replay, '\x1b[?1049h\x1b[?1005h\x1b[?1015h\x1b[5 q\x1b[?12l\x1b[?25l\x1b[2;6r\x1b[6;7H')
    const snapshot = replay.snapshot()
    for (const code of ['?1005h','?1015h','?12l','?25l','2;6r','5 q']) expect(snapshot).toContain('\x1b[' + code)
    await write(term, snapshot)
    expect(term.options.cursorStyle).toBe('bar')
    expect(term.options.cursorBlink).toBe(false)
    expect(term.buffer.active.cursorX).toBe(6)
    await write(term, '\n')
    expect(term.buffer.active.cursorY).toBe(5)
    await write(replay, '\x1b[!p\x1b[?1005;1015l')
    expect(replay.snapshot()).not.toMatch(/2;6r|\?25l|\?10(05|15)h/)
  } finally { term.dispose(); replay.dispose() }
})

it('bỏ khung bị cuộn khuất giữ nguyên từng ô và con trỏ kể cả khi dòng khác nhau', async () => {
  const replay = new Replay(24, 8, 256)
  const data = Array.from({ length: 12000 }, (_, i) => i + '\r\n').join('') + 'last'
  await write(replay, data)
  const cut = replay.superseded(data)
  expect(cut).toBeGreaterThan(0)
  expect(replay.superseded(data + '\x1b[0m')).toBe(0)
  const render = async (text: string, rows = 8, scrollback = 256) => {
    const term = new Terminal({ allowProposedApi: true, cols: 24, rows, scrollback })
    await write(term, '\x1b[31mfirst' + text)
    const b = term.buffer.active
    const values = [b.cursorX, b.cursorY, ...Array.from({ length: b.length }, (_, i) => b.getLine(i)?.translateToString())]
    term.dispose()
    return values
  }
  expect(safeSkip(cut, replay.lineLimit, 8, 256)).toBe(cut)
  for (const [rows, history] of [[8, 256], [14, 256], [8, 512]]) {
    const start = safeSkip(cut, replay.lineLimit, rows, history)
    expect(await render(data.slice(start), rows, history)).toEqual(await render(data, rows, history))
  }
  await write(replay, '\x1b[2;4r')
  await write(replay, data)
  expect(replay.superseded(data)).toBe(0)
  replay.dispose()
})

it('lề thoát khi resize, đổi scrollback và xóa màn hình vẫn đúng khi gắn lại', async () => {
  const replay = new Replay(32, 6, 16)
  await write(replay, 'start\r\n' + 'hi\r\n'.repeat(12) + '\x1b[2;4r')
  replay.resize(32, 7)
  replay.setScrollback(2)
  await write(replay, '')
  expect(replay.snapshot()).not.toMatch(/start|2;4r/)
  replay.clear()
  await write(replay, 'after')
  expect(replay.snapshot()).not.toContain('hi')
  expect(replay.snapshot()).toContain('after')
  replay.dispose()
})

it('không bỏ nhầm CRLF của OSC tách qua nhiều lần đọc PTY', async () => {
  const replay = new Replay(24, 6, 20)
  try {
    const data = 'x\r\n'.repeat(4000)
    await write(replay, '\x1b')
    await write(replay, ']0;')
    await write(replay, data)
    await write(replay, data)
    expect(replay.superseded(data)).toBe(0)
    await write(replay, '\x07')
    await write(replay, 'visible')
    await write(replay, data)
    expect(replay.superseded(data)).toBeGreaterThan(0)
  } finally { replay.dispose() }
})

it('alt screen mới không kế thừa lề cũ, reset SGR-pixels bỏ cả SGR', async () => {
  const replay = new Replay(24, 8, 10)
  try {
    await write(replay, '\x1b[?1049h\x1b[2;6r\x1b[?1016;1006h')
    expect(replay.snapshot()).toContain('\x1b[?1006h')
    await write(replay, '\x1b[?1049l\x1b[?1049h\x1b[?1016l')
    expect(replay.snapshot()).not.toMatch(/2;6r|\?10(06|16)h/)
  } finally { replay.dispose() }
})
