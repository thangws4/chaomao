import { randomUUID } from 'node:crypto'
import { mkdir, readFile, symlink, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { expect, it, vi } from 'vitest'
import { agents, type LaunchSpec } from '../../src/chat/agents'
import { displayText } from '../../src/chat/preview'
import { display, mergeWindows, project, projectHeader, projectUsage } from '../../src/chat/patch'
import { validate, type ClientMessage } from '../../src/chat/protocol'
import { Session } from '../../src/chat/session'
import { prepare } from '../../src/chat/ui/files'
import { home } from './helpers'

vi.mock('vscode', () => ({ l10n: { t: (s: string) => s } }))

it('giữ nguyên câu thường, code, markdown, slash command và đường dẫn hợp lệ', () => {
  const other = join(home, 'other')
  const cwd = join(home, 'work')
  const text = [
    'The basic idea is simple; the token expires.', 'const apiKey = loadKey(); monkey = 3',
    'Run /help, or a / b, see </div>', 'x = a // 2', '[docs](https://example.test/a/b) src/foo/bar',
    join(cwd, 'src', 'index.ts'), join(other, 'test.ts')
  ].join('\n')
  expect(project({ kind: 'user', id: '1', text, attachments: [] }, cwd, [other])).toMatchObject({ text })
  expect(project({ kind: 'assistant', id: '2', markdown: text, streaming: false }, cwd, [other])).toMatchObject({ markdown: text })
  const code = [
    "fetch('/api/v1/users')", '#!/usr/bin/env node', "line.split('\\\\n')", '[x](/docs/a/b), next', 'cat /etc/hosts'
  ].join('\n')
  expect(project({ kind: 'assistant', id: '3', markdown: code, streaming: false }, cwd)).toMatchObject({ markdown: code })
  expect(project({ kind: 'tool', id: '4', toolKind: 'execute', title: 'cat /etc/hosts', status: 'completed', locations: [], output: code }, cwd))
    .toMatchObject({ title: 'cat /etc/hosts', output: code })
  expect(displayText('key sk-synthetic /home/x')).toBe('key [redacted] /home/x')
  expect(display(join(home, 'work-private', 'other'), [cwd])).toBe('[…]')
  expect(display('C:\\private\\other /var/tmp/test')).toBe('[…] […]')
  const five = { key: 'five_hour', label: '5 giờ', usedPercent: 10 }
  const week = { key: 'seven_day', label: 'Tuần', usedPercent: 40 }
  expect(mergeWindows([five, week], [{ ...week, usedPercent: 55 }])).toEqual([five, { ...week, usedPercent: 55 }])
  expect(mergeWindows([five], [week])).toEqual([five, week])
  expect(mergeWindows([five], undefined)).toEqual([five])
  expect(projectUsage({ windows: [week] }).windows).toEqual([week])
  for (const prefix of ['sk-', 'eyJ', 'ghp_', 'ya29.', 'AIza']) {
    expect(display(prefix + 'synthetic')).toBe('[redacted]')
  }
})

const tab = randomUUID()
const file = { type: 'file', path: 'src/a.ts', range: { start: 1, end: 2 } } as const
const image = { type: 'image', mimeType: 'image/png', data: 'YQ==' } as const

it('giới hạn từng message UI và từ chối khóa thừa kể cả trong tệp và ảnh', () => {
  expect(validate({ type: 'focus', focused: 'false' })).toBe(false)
  const valid: ClientMessage[] = [
    { type: 'focus', focused: false },
    { type: 'setMode', tab, mode: 'plan' }, { type: 'setOption', tab, id: 'model', value: 'small' },
    { type: 'openDiff', tab, id: '3', index: 1 }, { type: 'files', tab, query: '' },
    { type: 'insert', tab, text: 'line' }, { type: 'history', tab }, { type: 'load', tab, id: randomUUID() },
    { type: 'prompt', tab, text: '', attachments: [file, image] }, { type: 'enqueue', tab, text: 'later', attachments: [image] }
  ]
  for (const m of valid) {
    expect(validate(m)).toBe(true)
    expect(validate({ ...m, sessionId: 'forged' })).toBe(false)
  }
  for (const m of [
    { type: 'openDiff', id: '3', index: -1 }, { type: 'openDiff', id: '-1', index: 0 },
    { type: 'setMode', mode: 'a\nb' }, { type: 'setOption', id: 'model', value: {} },
    { type: 'files', query: 'x'.repeat(257) }, { type: 'insert', text: 'x'.repeat(100001) },
    { type: 'load', id: 'fake-1' }, { type: 'history', cwd: home }
  ]) expect(validate({ tab, ...m })).toBe(false)
  const prompt = (attachments: unknown) => validate({ type: 'prompt', tab, text: 'hi', attachments })
  for (const a of [null, { ...file, path: '../outside' }, { ...file, path: '/etc/test' }, { ...file, path: 'C:\\outside' },
    { ...file, uri: 'file://forged' }, { ...file, range: { start: 3, end: 1 } },
    { ...file, range: { start: 1, end: 2, cwd: home } }, { ...image, mimeType: 'image/svg+xml' },
    { ...image, data: '====' }, { ...image, data: 'x'.repeat(6990508) }, { ...image, url: 'https://example.test' }
  ]) expect(prompt([a])).toBe(false)
  const almost = { ...image, data: 'A'.repeat(6990507) + '=' }
  expect(prompt([almost])).toBe(true)
  expect(prompt([almost, image])).toBe(false)
})

async function fake(test: (s: Session) => Promise<void>, hooks: Partial<LaunchSpec> = {}, report = vi.fn()) {
  const s = new Session(home, vi.fn(), vi.fn(), report)
  s.start(Promise.resolve({ ...agents.antigravity('', '', {}), file: process.execPath,
    args: [resolve('test/fakes/acpAgent.mjs')], ...hooks }))
  try {
    await vi.waitFor(() => expect(s.status).toBe('idle'), { timeout: 5000 })
    await test(s)
  } finally { await s.dispose() }
}

it('lọc tên biến tới tiến trình cháu của agent stdio, giữ PATH và HOME', async () => {
  const forbidden = ['CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'GEMINI_API_KEY',
    'CLAUDE_CODE_PLUGIN_DIRS', 'CLAUDECODE', 'ORCA_TEST', 'ASTRA_CODEX_HOME', 'VSCODE_PID', 'VSCODE_IPC_HOOK_CLI',
    'ELECTRON_NO_ATTACH_CONSOLE', 'ELECTRON_RUN_AS_NODE', 'CHROME_DESKTOP', 'GDK_BACKEND', 'APP_SERVER_LOGS']
  for (const key of forbidden) vi.stubEnv(key, 'inherited')
  await fake(async s => {
    await s.prompt('ui-env')
    const names: string[] = JSON.parse(await readFile(join(home, 'child-names.json'), 'utf8'))
    expect(names).toEqual(expect.arrayContaining(['HOME', 'PATH']))
    expect(names.filter(k => forbidden.includes(k))).toEqual([])
  })
})

it('chỉ cho phép mode và model đã quảng bá, cập nhật context và lệnh không gửi metadata', () => fake(async s => {
  expect(s.header.modes?.map(m => m.id)).toEqual(['default', 'plan'])
  await s.configure({ mode: 'auto' })
  await s.configure({ id: 'mode', value: 'auto' })
  await s.configure({ id: 'model', value: 'forged' })
  expect(s.header).toMatchObject({ mode: 'default', model: 'small', image: true })
  await s.configure({ mode: 'plan' })
  await s.configure({ id: 'model', value: 'large' })
  await s.prompt('ui-header')
  const header = projectHeader({ account: 'Demo', provider: 'antigravity', ...s.header })
  expect(header).toMatchObject({ mode: 'plan', model: 'large', modelOption: 'model', context: { used: 25, size: 100 } })
  const window = { key: 'internal', label: '5 giờ', usedPercent: 72, _meta: { hidden: true } }
  const usage = projectHeader({ ...header, windows: [window], plan: 'Pro' })
  expect(usage.windows).toMatchObject([{ label: '5 giờ', usedPercent: 72 }])
  expect(JSON.stringify(usage)).not.toMatch(/internal|hidden|_meta/)
  expect(header.commands).toEqual([{ name: 'help', description: 'Help' }])
  expect((await s.list()).map(r => r.title)).toEqual(['History'])
}))

it('provider thay item theo khóa, cập nhật usage và xử lý lỗi mà không lộ payload', async () => {
  const report = vi.fn()
  const usage = { plan: 'Test', windows: [{ key: 'primary', label: '5 giờ', usedPercent: 68 }] }
  await fake(async s => {
    await s.prompt('error')
    expect(report).toHaveBeenCalledWith(usage)
    expect(s.header.context).toEqual({ used: 2, size: 4 })
    expect(s.model.items.filter(i => i.kind === 'notice')).toEqual([{ kind: 'notice', id: '0', text: 'prompt' }])
    expect(s.model.items.at(-1)).toMatchObject({ kind: 'error', message: expect.stringMatching(/hạn mức/) })
    await s.prompt('ui-header')
    expect(s.model.items.at(-1)?.kind).toBe('auth')
    expect(s.status).toBe('failed')
  }, {
    observe(event, sink) {
      if (event.type === 'open') sink.put({ kind: 'notice', text: 'start' }, 'progress')
      if (event.type === 'error') {
        sink.put({ kind: 'notice', text: event.phase }, 'progress')
        sink.usage(usage)
        sink.header({ context: { used: 2, size: 4 } })
      }
      if (event.type === 'turn') sink.login()
    }
  }, report)
})

it('ảnh chỉ gửi khi có capability, đường dẫn ACP do host tạo và không trả dữ liệu ảnh về webview', () => fake(async s => {
  await writeFile(join(home, 'sample.txt'), 'a\nb')
  const attachments = [{ ...file, path: 'sample.txt' }, image]
  await expect(prepare(home, attachments, false)).rejects.toThrow()
  await s.prompt('ui-attachments', await prepare(home, attachments, true))
  expect(s.status).toBe('idle')
  const item = project(s.model.items[0], home)
  expect(item).toMatchObject({ attachments: [{ name: 'sample.txt:1-2' }, { name: 'image/png' }] })
  expect(JSON.stringify(item)).not.toContain(image.data)
}))

it.skipIf(process.platform === 'win32')('không tạo resource_link cho symlink thoát cwd', async () => {
  const cwd = join(home, 'nested')
  await mkdir(cwd)
  await writeFile(join(home, 'outside'), '')
  await symlink(join(home, 'outside'), join(cwd, 'escape'))
  await expect(prepare(cwd, [{ type: 'file', path: 'escape' }], true)).rejects.toThrow()
})

it('mất tiến trình trong lượt không trở về idle', () => fake(async s => {
  await s.prompt('ui-exit')
  await vi.waitFor(() => expect(s.status).toBe('failed'))
  expect(s.model.items.at(-1)).toMatchObject({ kind: 'error', retryable: false })
}))

it('giữ nhãn Codex khi thiếu độ dài cửa sổ mà không gửi khóa của provider', () => {
  const header = projectHeader({ account: 'Demo', provider: 'codex', windows: [
    { key: 'codex:primary', label: '' }, { key: 'codex:secondary', label: '' }
  ] })
  expect(header.windows).toMatchObject([{ key: '0', label: 'Chính' }, { key: '1', label: 'Phụ' }])
})

it.each(['claude', 'codex'] as const)('%s không coi 429 và rate limit tạm thời là hết hạn mức', provider => {
  const { classify } = agents[provider]('', '', {})
  for (const code of [429, -32603]) {
    const error = Object.assign(Error('rate limit, last status: 429'), { code,
      data: { errorKind: 'rate_limit', codexErrorInfo: 'rateLimitExceeded' } })
    expect(classify!(error, 'prompt')).toBeUndefined()
  }
  expect(classify!({ code: -32003 }, 'prompt')).toBe('quota')
})
