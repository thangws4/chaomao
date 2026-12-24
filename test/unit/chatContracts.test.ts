import { commandList, commandQuery, route } from '../../src/chat/commands'
import { chatStrings } from '../../src/chat/strings'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, realpath, symlink, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, it, vi } from 'vitest'
import { agents, type LaunchSpec } from '../../src/chat/agents'
import { displayText } from '../../src/chat/preview'
import { display, mergeWindows, project, projectHeader, projectUsage } from '../../src/chat/patch'
import { validate, type ClientMessage } from '../../src/chat/protocol'
import { validProposal } from '../../src/chat/validation'
import { Session } from '../../src/chat/session'
import { prepare } from '../../src/chat/ui/files'
import { home } from './helpers'

vi.mock('vscode', () => ({ l10n: { t: (s: string) => s } }))

it('giữ nguyên câu thường, code, markdown, slash command và đường dẫn hợp lệ', () => {
  const other = join(home, 'other')
  const cwd = join(home, 'work')
  const text = [
    'The basic idea is simple; the token expires.', 'const apiKey = loadKey(); monkey = 3',
    '$x^2$ và \\(x_i\\)', '$$\n\\frac{1}{2}\n$$', '\\[a+b\\]',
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

it('chỉ nhận vị trí hợp lệ và kiểm tra cả tệp trong bản nháp khi chuyển chat', () => {
  const draft = { type: 'compose', tab, text: '', remind: false }
  for (const m of [
    ...['editor', 'window', 'side'].map(where => ({ type: 'place', tab, where })),
    draft, { ...draft, attachments: [] }, { ...draft, attachments: [file, image] }
  ]) {
    expect(validate(m)).toBe(true)
    expect(validate({ ...m, tab: 'fake-1' })).toBe(false)
    expect(validate({ ...m, extra: true })).toBe(false)
  }
  for (const where of [undefined, 'sidebar', ['window'], 1]) expect(validate({ type: 'place', tab, where })).toBe(false)
  for (const change of [{ text: 'x'.repeat(100001) }, { remind: 1 }, { attachments: null },
    { attachments: [{ ...file, path: '/outside' }] }, { attachments: [{ ...image, data: '====' }] },
    { attachments: [{ ...file, extra: true }] }]) expect(validate({ ...draft, ...change })).toBe(false)
})

it('giới hạn từng message UI và từ chối khóa thừa kể cả trong tệp và ảnh', () => {
  expect(validate({ type: 'focus', focused: 'false' })).toBe(false)
  const valid: ClientMessage[] = [
    { type: 'focus', focused: false }, { type: 'newSession', tab },
    { type: 'setMode', tab, mode: 'plan' }, { type: 'setOption', tab, id: 'model', value: 'small' },
    { type: 'switch', tab, account: randomUUID() },
    { type: 'runTask', tab, id: randomUUID(), account: randomUUID(), value: { title: 'Test', task: 'Read' }, access: 'read' },
    { type: 'prompt', tab, text: 'hi', handoff: 'excerpt' },
    { type: 'openDiff', tab, id: '3', index: 1 }, { type: 'files', tab, query: '' },
    { type: 'cloud', tab }, { type: 'write', tab, text: '', dictate: true }, { type: 'review', tab, id: '3' },
    { type: 'prompt', tab, text: 'hi', attachments: [{ ...file, open: true }] },
    { type: 'manage', tab, id: randomUUID() },
    { type: 'insert', tab, text: 'line' }, { type: 'history', tab }, { type: 'load', tab, id: randomUUID() },
    { type: 'prompt', tab, text: '', attachments: [file, image] }, { type: 'enqueue', tab, text: 'later', attachments: [image] }
  ]
  for (const m of valid) {
    expect(validate(m)).toBe(true)
    expect(validate({ ...m, sessionId: 'forged' })).toBe(false)
  }
  for (const m of [
    { type: 'prompt', text: 'hi', handoff: 'x'.repeat(16001) },
    { type: 'enqueue', text: 'hi', handoff: 'excerpt' },
    { type: 'runTask', id: randomUUID(), account: randomUUID(), value: { title: 'Test', task: 'Read', extra: true }, access: 'read' },
    { type: 'openDiff', id: '3', index: -1 }, { type: 'openDiff', id: '-1', index: 0 },
    { type: 'setMode', mode: 'a\nb' }, { type: 'setOption', id: 'model', value: {} },
    { type: 'files', query: 'x'.repeat(257) }, { type: 'insert', text: 'x'.repeat(100001) },
    { type: 'write', text: 'x'.repeat(100001), dictate: false }, { type: 'write', text: 'x' }, { type: 'review', id: '-1' },
    { type: 'manage', id: 'fake-1' }, { type: 'manage', id: randomUUID(), action: 'delete' },
    { type: 'load', id: 'fake-1' }, { type: 'history', cwd: home }
  ]) expect(validate({ tab, ...m })).toBe(false)
  const prompt = (attachments: unknown) => validate({ type: 'prompt', tab, text: 'hi', attachments })
  for (const a of [null, { ...file, open: false }, { type: 'file', path: 'a', key: randomUUID(), open: true }, { ...image, open: true }, { ...file, path: '../outside' }, { ...file, path: '/etc/test' }, { ...file, path: 'C:\\outside' },
    { ...file, uri: 'file://forged' }, { ...file, range: { start: 3, end: 1 } },
    { ...file, range: { start: 1, end: 2, cwd: home } }, { ...image, mimeType: 'image/svg+xml' },
    { ...image, data: '====' }, { ...image, data: 'x'.repeat(6990508) }, { ...image, url: 'https://example.test' }
  ]) expect(prompt([a])).toBe(false)
  const almost = { ...image, data: 'A'.repeat(6990507) + '=' }
  expect(prompt([almost])).toBe(true)
  expect(prompt([almost, image])).toBe(false)
})

async function fake(test: (s: Session) => Promise<void>, hooks: Partial<LaunchSpec> = {}, report = vi.fn(), analysisOnly = false) {
  const s = new Session(home, vi.fn(), vi.fn(), report, undefined, undefined, analysisOnly)
  s.start(Promise.resolve({ ...agents.antigravity('', '', {}), file: process.execPath,
    args: [resolve('test/fakes/acpAgent.mjs')], ...hooks }))
  try {
    await vi.waitFor(() => expect(s.status).toBe('idle'), { timeout: 5000 })
    await test(s)
  } finally { await s.dispose() }
}

it.each([
  ['claude', '', ['auto'], 'auto'],
  ['codex', '', ['agent'], 'agent'],
  ['antigravity', '', ['default'], 'default'],
  ['claude', 'missing', ['default'], 'default'],
  ['claude', 'reject', ['auto', 'default'], 'default'],
  ['codex', 'reject', ['agent', 'read-only'], 'read-only'],
  ['claude', 'fallback', ['auto', 'default'], 'default'],
  ['claude', 'reject-all', ['auto', 'default'], undefined],
  ['claude', 'unexpected', ['auto'], undefined]
] as const)('%s xác nhận mode hội thoại chính mới trước khi nhận prompt (%s)', async (provider, scenario, calls, expected) => {
  const log = join(home, randomUUID())
  const statuses: string[] = []
  const s = new Session(home, vi.fn(), line => {
    if (line === '→ session/set_mode') {
      statuses.push(s.status)
      void s.prompt('too early')
    }
  })
  s.start(Promise.resolve({ ...agents[provider]('', '', {}), file: process.execPath,
    args: [resolve('test/fakes/acpAgent.mjs')], env: { FAKE_SETTINGS: provider, FAKE_STARTUP: scenario, FAKE_MODE_LOG: log }
  }), undefined, 'new-primary')
  try {
    expect(await s.opened).toBe(!!expected)
    expect((await readFile(log, 'utf8')).trim().split('\n')).toEqual(calls)
    expect(statuses).toEqual(calls.map(() => 'starting'))
    expect(s.model.items.some(i => i.kind === 'user')).toBe(false)
    if (!expected) {
      expect(s.status).toBe('failed')
      expect(s.lifetime.signal.aborted).toBe(true)
      return
    }
    expect(s.header.mode).toBe(expected)
    await s.prompt('ui-header')
    expect(s.status).toBe('idle')
    expect(s.header.context?.used).toBe(25)
  } finally { await s.dispose() }
})

it.each(['claude', 'codex'] as const)('%s không khởi động Auto khi nạp lịch sử', async provider => {
  const spec = agents[provider]('', '', {})
  const s = new Session(home, vi.fn(), vi.fn())
  s.start(Promise.resolve({ ...spec, file: process.execPath, args: [resolve('test/fakes/acpAgent.mjs')],
    env: { FAKE_SETTINGS: provider } }), 'fake-23', 'new-primary')
  try {
    expect(await s.opened).toBe(true)
    expect(s.header.mode).toBe(spec.mode)
    expect(s.model.items.some(i => i.kind === 'assistant')).toBe(true)
  } finally { await s.dispose() }
})

it.each([
  ['claude', 'auto', 'fake-23', 'restore-primary', 'auto'],
  ['claude', 'default', 'fake-23', 'restore-primary', 'default'],
  ['claude', 'acceptEdits', 'fake-23', 'restore-primary', 'default'],
  ['claude', 'auto', 'fake-901', 'restore-primary', 'default'], // The conversation is gone.
  ['claude', 'default', 'fake-23', 'restore-empty', 'auto'],
  ['claude', 'auto', 'fake-23', undefined, 'default'], // A finished subagent.
  ['codex', 'agent', 'fake-23', 'restore-primary', 'agent'],
  ['codex', 'workspace-write', 'fake-23', 'restore-primary', 'read-only']
] as const)('reopens a %s conversation in %s (%s, %s) in %s', async (provider, resumed, load, purpose, mode) => {
  const s = new Session(home, vi.fn(), vi.fn())
  s.start(Promise.resolve({ ...agents[provider]('', '', {}), file: process.execPath, args: [resolve('test/fakes/acpAgent.mjs')],
    env: { FAKE_SETTINGS: provider, FAKE_RESUMED: resumed } }), load, purpose)
  try {
    expect(await s.opened).toBe(true)
    expect(s.header.mode).toBe(mode)
  } finally { await s.dispose() }
})

it.each([
  ['claude', 'effort', 'max', 'acceptEdits', ['default', 'acceptEdits', 'plan', 'auto']],
  ['codex', 'reasoning_effort', 'xhigh', 'workspace-write', ['read-only', 'workspace-write', 'agent']],
  ['antigravity', 'thought_level', 'xhigh', 'accept-edits', ['default', 'accept-edits', 'plan']]
] as const)('%s chỉ gửi mức Effort đã công bố và yêu cầu xác nhận mode rộng hơn',
  (provider, id, value, mode, modes) => fake(async s => {
    const initial = s.header.mode
    expect(s.header.modes?.map(m => m.id)).toEqual(modes)
    expect(s.header.effort?.id).toBe(id)
    const before = s.header.effort?.current
    await s.configure({ id, value: 'unlisted' })
    await s.configure({ id: 'mode', value: mode })
    await s.configure({ mode })
    await s.configure({ mode }, async () => false)
    expect(s.header).toMatchObject({ mode: initial, effort: { current: before } })
    const approve = vi.fn(async () => true)
    for (const forbidden of ['bypassPermissions', 'agent-full-access']) await s.configure({ mode: forbidden }, approve)
    expect(approve).not.toHaveBeenCalled()
    await s.configure({ mode }, approve)
    expect(approve).toHaveBeenCalledWith(expect.objectContaining({ id: mode }))
    expect(s.header.mode).toBe(mode)
    await s.configure({ id, value })
    expect(projectHeader({ ...s.header, account: 'Demo', provider }).effort?.current).toBe(value)
    await s.configure({ id, value: 'medium' })
    expect(s.status).toBe('idle')
    expect(s.header.effort?.current).toBe(value)
    expect(s.model.items.at(-1)?.kind).toBe('notice')
    await s.configure({ id: 'model', value: 'large' })
    expect(s.header.effort).toBeUndefined()
    await s.configure({ id, value })
    expect(s.status).toBe('idle')
  }, { ...agents[provider]('', '', {}), file: process.execPath,
    args: [resolve('test/fakes/acpAgent.mjs')], env: { FAKE_SETTINGS: provider } }))

it('applies the approved model and effort before a task, and refuses to run with another model', async () => {
  const spec = { ...agents.codex('', '', {}), file: process.execPath,
    args: [resolve('test/fakes/acpAgent.mjs')], env: { FAKE_SETTINGS: 'codex' } }
  await fake(async s => {
    await s.prepare({ model: 'SMALL', effort: 'High' })
    expect(s.status).toBe('idle')
    expect(s.header).toMatchObject({ model: 'small', effort: { current: 'high' } })
    await s.prepare({ model: 'Large', effort: 'high' })
    expect(s.header.model).toBe('large')
    expect(s.status).toBe('idle')
    expect(s.model.items.at(-1)).toMatchObject({ kind: 'notice', text: expect.stringContaining('no effort level') })
  }, spec)
  await fake(async s => {
    await s.prepare({ model: 'unlisted' })
    expect(s.status).toBe('failed')
    expect(s.model.items.at(-1)).toMatchObject({ kind: 'error', message: expect.stringContaining('cannot use the model') })
  }, spec)
})

it('accepts only bounded settings in proposals and approvals', () => {
  const task = { title: 'Test', task: 'Read' }
  expect(validProposal(task)).toBe(true)
  expect(validProposal({ ...task, account: randomUUID(), model: 'gpt-6.2-sol', effort: 'high' })).toBe(true)
  for (const extra of [{ model: '' }, { model: 'a\nb' }, { effort: 'x'.repeat(101) }, { account: 1 }, { access: 'write' }])
    expect(validProposal({ ...task, ...extra })).toBe(false)
  const run = { type: 'runTask', tab, id: randomUUID(), account: randomUUID(), value: task, access: 'read' }
  expect(validate({ ...run, model: 'small', effort: 'high' })).toBe(true)
  expect(validate({ ...run, model: 'small' })).toBe(true)
  for (const extra of [{ model: undefined }, { effort: ' ' }, { model: 'small', other: 1 }]) expect(validate({ ...run, ...extra })).toBe(false)
})

it('không nới sandbox cho subagent Codex chỉ đọc kể cả khi adapter công bố mode rộng hơn', () => fake(async s => {
  const approve = vi.fn(async () => true)
  await s.configure({ mode: 'workspace-write' }, approve)
  await s.configure({ mode: 'agent' }, approve)
  expect(approve).not.toHaveBeenCalled()
  expect(s.header).toMatchObject({ mode: 'read-only', modes: [{ id: 'read-only' }] })
}, { ...agents.codex('', '', {}), file: process.execPath, args: [resolve('test/fakes/acpAgent.mjs')],
  env: { FAKE_SETTINGS: 'codex' } }, vi.fn(), true))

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
  expect(header.commands).toEqual([{ name: 'help', description: 'Help' }])
  expect((await s.list()).map(r => r.title)).toEqual(['History'])
}))

it('names the model that Claude calls "Default (recommended)" when it opens a conversation again', () => fake(async s => {
  const list = (description: string) => {
    s.model.configOptions = [{ id: 'model', type: 'select', category: 'model', name: 'Model', currentValue: 'default', options: [
      { value: 'default', name: 'Default (recommended)', description }, { value: 'opus', name: 'Opus 5.6' }, { value: 'sonnet', name: 'Sonnet 5.6' }] }]
    return { model: s.header.model, ids: s.header.models?.map(m => m.id) }
  }
  expect(list('Opus 5.6')).toEqual({ model: 'opus', ids: ['opus', 'sonnet'] })
  // Without a model of that name, the entry stays.
  expect(list('claude-next')).toEqual({ model: 'default', ids: ['default', 'opus', 'sonnet'] })
  await Promise.resolve()
}))

it('đổi tên và xóa đúng phiên qua ACP khi rảnh và còn kết nối', () => fake(async s => {
  expect(await s.rename('fake-8', 'Mới')).toBe(true)
  expect((await s.list()).map(r => r.title)).toEqual(['History', 'Mới'])
  expect(await s.remove(s.sessionId!)).toBe(false)
  expect(s.send('wait')).toBe(true)
  expect(await s.rename('fake-8', 'Bận')).toBe(false)
  expect(await s.remove('fake-8')).toBe(false)
  await s.cancel()
  await vi.waitFor(() => expect(s.status).toBe('idle'))
  expect(await s.remove('fake-8')).toBe(true)
  expect((await s.list()).map(r => r.title)).toEqual(['History'])
  await expect(s.rename('fake-8', 'Mất')).rejects.toThrow()
  await s.dispose()
  expect(await s.rename('fake-8', 'Đóng')).toBe(false)
  expect(await s.remove('fake-8')).toBe(false)
}, { env: { FAKE_HISTORY: 'fake-8' } }))

it('không đổi tên hay xóa nếu CLI không công bố khả năng tương ứng', () => fake(async s => {
  expect(await s.rename('fake-8', 'Mới')).toBe(false)
  expect(await s.remove('fake-8')).toBe(false)
}))

it.skipIf(process.platform === 'win32')('lists earlier sessions of a folder that was opened through a link', async () => {
  const link = join(home, 'linked-project')
  await symlink(home, link)
  const s = new Session(link, vi.fn(), vi.fn())
  s.start(Promise.resolve({ file: process.execPath, args: [resolve('test/fakes/acpAgent.mjs')], mode: 'default', env: {} }))
  try {
    await vi.waitFor(() => expect(s.status).toBe('idle'), { timeout: 5000 })
    await vi.waitFor(async () => expect((await s.list()).map(r => r.title)).toEqual(['History']))
  } finally { await s.dispose() }
})

it('provider thay item theo khóa, cập nhật usage và xử lý lỗi mà không lộ payload', async () => {
  const report = vi.fn()
  const usage = { plan: 'Test', windows: [{ key: 'primary', label: '5 giờ', usedPercent: 68 }] }
  await fake(async s => {
    await s.prompt('error')
    expect(report).toHaveBeenCalledWith(usage)
    expect(s.header.context).toEqual({ used: 2, size: 4 })
    expect(s.model.items.filter(i => i.kind === 'notice')).toEqual([{ kind: 'notice', id: '0', text: 'prompt' }])
    expect(s.model.items.at(-1)).toMatchObject({ kind: 'error', message: expect.stringMatching(/usage limit/i) })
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
  // Only a file that the user picked can be outside, and the webview cannot make up its key.
  const key = randomUUID(), attachment = { type: 'file', path: 'outside', key } as const
  const picked = new Map([[key, await realpath(join(home, 'outside'))]])
  expect((await prepare(cwd, [attachment], true, picked)).blocks).toEqual([
    { type: 'resource_link', uri: pathToFileURL(picked.get(key)!).href, name: 'outside' }])
  await expect(prepare(cwd, [{ ...attachment, key: randomUUID() }], true, picked)).rejects.toThrow()
  const message = { type: 'prompt', tab: randomUUID(), text: '' }
  expect(validate({ ...message, attachments: [attachment] })).toBe(true)
  expect(validate({ ...message, attachments: [{ ...attachment, key: '/etc/passwd' }] })).toBe(false)
})

it('mất tiến trình trong lượt không trở về idle, và nêu lý do trong chat lẫn log', async () => {
  const trace = vi.fn()
  const s = new Session(home, vi.fn(), trace)
  s.start(Promise.resolve({ ...agents.antigravity('', '', {}), file: process.execPath, args: [resolve('test/fakes/acpAgent.mjs')] }))
  try {
    await vi.waitFor(() => expect(s.status).toBe('idle'), { timeout: 5000 })
    await s.prompt('ui-exit')
    await vi.waitFor(() => expect(s.status).toBe('failed'))
    // The unit tests do not fill in the values of a text.
    expect(s.model.items.at(-1)).toMatchObject({ kind: 'error', retryable: false, message: 'Lost connection to the CLI. It ended with code {0}.' })
    const always = trace.mock.calls.filter(([, keep]) => keep).map(([line]) => String(line))
    expect(always).toContainEqual(expect.stringMatching(/ The CLI ended · 13 · out of tea$/))
    expect(always.join()).not.toContain('ui-exit')
  } finally { await s.dispose() }
})

it('không ghi lý do khi chính người dùng đóng phiên', async () => {
  const trace = vi.fn()
  const s = new Session(home, vi.fn(), trace)
  s.start(Promise.resolve({ ...agents.antigravity('', '', {}), file: process.execPath, args: [resolve('test/fakes/acpAgent.mjs')] }))
  await vi.waitFor(() => expect(s.status).toBe('idle'), { timeout: 5000 })
  await s.dispose()
  expect(trace.mock.calls.filter(([, keep]) => keep)).toEqual([])
})

it.each(['claude', 'codex', 'antigravity'] as const)('%s không coi 429 và rate limit tạm thời là hết hạn mức', provider => {
  const { classify } = agents[provider]('', '', {})
  for (const code of [429, -32603]) {
    const error = Object.assign(Error('rate limit, last status: 429'), { code,
      data: { errorKind: 'rate_limit', codexErrorInfo: 'rateLimitExceeded' } })
    expect(classify!(error, 'prompt')).toBeUndefined()
  }
  expect(classify!({ code: -32003 }, 'prompt')).toBe('quota')
})

it('hợp nhất lệnh theo phiên, ưu tiên lệnh cục bộ không đối số và giữ đối số ACP', () => {
  const local = ['help', 'model', 'mode', 'sessions', 'new', 'agent', 'plugins']
  const strings = chatStrings()
  expect(commandList(strings).map(c => c.action)).toEqual(local)
  const commands = [{ name: 'help', description: 'topic' }, { name: 'status', description: 'ACP' },
    { name: 'status', description: 'duplicate' }, { name: 'tool:run', description: '' }]
  expect(commandList(strings, commands).map(c => c.name)).toEqual([...local.map(n => '/' + n), '/status', '/tool:run'])
  expect(commandList(strings, commands, 'he')[0].description).toContain('topic')
  for (const name of local) expect(route('/' + name + ' ', commands)).toBe(name)
  expect(route('/plugin', commands)).toBe('plugins')
  expect(route('/help tools', commands)).toBe('prompt')
  expect(route('/help tools', [])).toBe('unknown')
  expect(route('/status', commands)).toBe('prompt')
  expect(route('/status')).toBe('unknown')
  expect(commandQuery('/$review-agent')).toBe('$review-agent')
  expect(route('/tool:run args', commands)).toBe('prompt')
  for (const value of ['/missing', '/missing args', '/logout', '/']) expect(route(value)).toBe('unknown')
  for (const value of ['/a/b', '/tmp/a.ts:20', 'a /help', '[/help](file)', '/** doc */', '// Note', '/ x', 'x/y']) {
    expect(route(value)).toBe('prompt')
    expect(commandQuery(value)).toBeUndefined()
  }
})
