import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { account, home } from './helpers'
import { mergePlugins } from '../../src/core/paths'
import { PluginCli, Plugins, type DeclaredCommand, type PluginOptions } from '../../src/chat/plugins'
import type { PluginMessage, PluginsView } from '../../src/chat/ui/protocol'
import type { ProviderAdapter, ProviderId } from '../../src/core/types'

vi.mock('vscode', () => ({ l10n: { t: (s: string, ...values: unknown[]) => s.replace(/\{(\d)\}/g, (_, i) => String(values[i])) } }))

const bin = join(home, 'bin'), log = join(home, 'calls'), cwd = join(home, 'work'), replies = join(home, 'replies.json')
const calls = () => readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line) as { args: string[]; input: string })
const answer = (value: Record<string, { out?: unknown; code?: number; err?: string } | undefined>) => writeFileSync(replies, JSON.stringify(value))

// The replies have the shapes that Claude Code 2.1.355, Codex and agy print.
const listed = [
  { id: 'demo@market', version: '1.0.0', scope: 'user', enabled: true, installPath: join(home, 'demo'), projectEnabled: false, hasUserConfig: true },
  { id: 'team@market', version: '2.0.0', scope: 'project', enabled: true, projectPath: join(home, 'other') },
  { id: 'cc-plugin-flag@builtin', version: 'unknown', scope: 'user', enabled: true, displayName: 'Steady feature flags', summary: 'Keeps a flag' },
  { id: 'cc-plugin-verbs@builtin', version: 'unknown', scope: 'user', enabled: true, displayName: 'Hidden' }
]
const offered = [
  { pluginId: 'demo@market', name: 'demo', marketplaceName: 'market', installCount: 9 },
  { pluginId: 'lint@market', name: 'lint', description: 'Finds mistakes', marketplaceName: 'market', installCount: 5 },
  { pluginId: 'review@market', name: 'review', description: 'Uses lint rules', marketplaceName: 'market', installCount: 50 },
  { pluginId: '--evil', name: 'evil', marketplaceName: 'market' }
]
const claude = {
  'plugin list --json': { out: listed }, 'plugin list --json --available': { out: { installed: listed, available: offered } },
  'plugin marketplace list --json': { out: [{ name: 'market', source: 'github', repo: 'owner/repo' }] }
}

beforeEach(() => {
  for (const dir of [bin, cwd, join(home, 'demo', '.claude-plugin')]) mkdirSync(dir, { recursive: true })
  writeFileSync(join(home, 'demo', '.claude-plugin', 'plugin.json'), '{"description":"Shows a demo"}')
  writeFileSync(log, '')
  const script = `#!${process.execPath}
const fs = require('node:fs'), args = process.argv.slice(2)
const input = args.includes('--values-stdin') ? fs.readFileSync(0, 'utf8') : ''
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ args, input }) + '\\n')
const reply = JSON.parse(fs.readFileSync(${JSON.stringify(replies)}, 'utf8'))[args.join(' ')] ?? { out: { outcome: 'ok' } }
if (reply.err) process.stderr.write(reply.err)
if (reply.out) process.stdout.write(typeof reply.out === 'string' ? reply.out : JSON.stringify(reply.out))
process.exitCode = reply.code ?? 0
`
  for (const name of ['claude', 'codex', 'agy']) { writeFileSync(join(bin, name), script); chmodSync(join(bin, name), 0o755) }
  vi.stubEnv('PATH', bin + delimiter + process.env.PATH)
})
afterEach(() => vi.stubEnv('PATH', process.env.PATH!.replace(bin + delimiter, '')))

const adapter = { env: () => ({}), prepareHome: async () => {} } as unknown as ProviderAdapter
function panel(provider: ProviderId = 'claude', allow = vi.fn<(id: string, command: DeclaredCommand) => Promise<boolean>>(async () => true)) {
  let view: PluginsView | undefined
  const configure = vi.fn<(id: string, options: PluginOptions) => Promise<boolean>>(async () => true)
  const plugins = new Plugins({ adapter: () => adapter, allow, configure, post: (_, next) => { view = next } })
  const since = Date.now()
  const send = (m: Partial<PluginMessage> & { type: string }) => plugins.receive({ tab: 'tab', ...m } as PluginMessage, account('a', provider), cwd, since)
  const ready = (check: (view: PluginsView) => unknown) => vi.waitFor(() => { if (!view || view.busy.length || !check(view)) throw Error(JSON.stringify(view)); return view }, { timeout: 5000 })
  return { plugins, send, ready, allow, configure, open: () => { send({ type: 'plugins', query: '', reload: true }); return ready(v => v.installed && (v.available && v.marketplaces || !v.browse)) } }
}

it.skipIf(process.platform === 'win32')('lists plugins, hides internal ones and never offers an ID that looks like an option', async () => {
  answer(claude)
  const { plugins, open, send, ready } = panel()
  const view = await open()
  expect(view.installed).toEqual([
    expect.objectContaining({ id: 'demo@market', name: 'demo', description: 'Shows a demo', scope: 'user', removable: true, updatable: true, configurable: true }),
    expect.objectContaining({ id: 'team@market', elsewhere: true, removable: false, updatable: false }),
    expect.objectContaining({ id: 'cc-plugin-flag@builtin', name: 'Steady feature flags', builtin: true })
  ])
  expect(view.marketplaces).toEqual([{ name: 'market', source: 'owner/repo', removable: true, refreshable: true }])
  expect(view.available).toMatchObject({ total: 2, items: [{ id: 'review@market' }, { id: 'lint@market' }] })
  expect(view.restart).toBe(false)
  send({ type: 'plugins', query: 'LINT', reload: false })
  // A match in the name comes before one in the description.
  expect((await ready(v => v.query === 'LINT')).available!.items.map(p => p.id)).toEqual(['lint@market', 'review@market'])
  plugins.dispose()
})

it.skipIf(process.platform === 'win32')('runs only actions for listed plugins, and asks for a restart after a change', async () => {
  answer(claude)
  const { plugins, open, send, ready } = panel()
  await open()
  const before = calls().length
  send({ type: 'plugin', action: 'install', id: 'unknown@market', scope: 'user' })
  send({ type: 'plugin', action: 'uninstall', id: 'team@market', scope: 'project' })
  send({ type: 'plugin', action: 'disable', id: 'demo@market', scope: 'local' })
  send({ type: 'marketplace', action: 'remove', name: 'unknown' })
  expect(calls()).toHaveLength(before)
  send({ type: 'plugin', action: 'install', id: 'lint@market', scope: 'project' })
  expect(await ready(v => v.notes['lint@market'])).toMatchObject({ restart: true, notes: { 'lint@market': { text: 'Installed.' } } })
  send({ type: 'plugin', action: 'uninstall', id: 'demo@market', scope: 'user', keep: true })
  await ready(v => v.notes['demo@market'])
  send({ type: 'plugin', action: 'disable', id: 'cc-plugin-flag@builtin' })
  await ready(v => v.notes['cc-plugin-flag@builtin'])
  const changes = calls().map(c => c.args.join(' ')).filter(line => !line.startsWith('plugin list') && !line.startsWith('plugin marketplace list'))
  expect(changes).toEqual(['plugin install --json --scope project -- lint@market', 'plugin uninstall --json --scope user --keep-data -- demo@market',
    'plugin disable --json -- cc-plugin-flag@builtin'])
  plugins.dispose()
})

it.skipIf(process.platform === 'win32')('shows why the CLI refused, and keeps the session when nothing changed', async () => {
  answer({ ...claude, 'plugin install --json --scope user -- lint@market': { code: 1, err: '✘ Failed',
    out: 'Cloning…\n{"command":"install","outcome":"failed","message":"Plugin \\"lint\\" not found"}' },
  'plugin update --json --scope user -- demo@market': { out: '{"outcome":"ok","updateOutcome":"up_to_date"}' } })
  const { plugins, open, send, ready } = panel()
  await open()
  send({ type: 'plugin', action: 'install', id: 'lint@market', scope: 'user' })
  expect(await ready(v => v.notes['lint@market'])).toMatchObject({ restart: false, notes: { 'lint@market': { failed: true, text: 'Plugin "lint" not found' } } })
  send({ type: 'plugin', action: 'update', id: 'demo@market', scope: 'user' })
  expect(await ready(v => v.notes['demo@market'])).toMatchObject({ restart: false, notes: { 'demo@market': { text: 'Already up to date.' } } })
  plugins.dispose()
})

it.skipIf(process.platform === 'win32')('runs the command of a marketplace only after the user has seen exactly that command', async () => {
  const sha256 = 'a'.repeat(64)
  const refused = { code: 1, out: JSON.stringify({ outcome: 'failed', message: 'Needs a command', shownCommand: { kind: 'command_source', command: 'make plugin', sha256 } }) }
  answer({ ...claude, 'plugin install --json --scope user -- lint@market': refused })
  const accepted = 'plugin install --json --scope user --accept-command ' + sha256 + ' -- lint@market'
  const ran = () => calls().some(c => c.args.join(' ') === accepted)
  const { plugins, open, send, ready, allow } = panel()
  await open()
  allow.mockResolvedValueOnce(false)
  send({ type: 'plugin', action: 'install', id: 'lint@market', scope: 'user' })
  await vi.waitFor(() => expect(allow).toHaveBeenCalledWith('lint@market', { command: 'make plugin', url: undefined, sha256 }))
  await ready(() => true)
  expect(ran()).toBe(false)
  send({ type: 'plugin', action: 'install', id: 'lint@market', scope: 'user' })
  await ready(v => v.notes['lint@market'])
  expect(ran()).toBe(true)
  plugins.dispose()
})

it.skipIf(process.platform === 'win32')('keeps rows of other projects apart, and stops with its account', async () => {
  const row = { id: 'team@market', version: '2.0.0', scope: 'project', enabled: true }
  answer({ ...claude, 'plugin list --json': { out: [{ ...row, projectPath: join(home, 'other') }, { ...row, projectPath: cwd }] } })
  const { plugins, open, send, ready } = panel()
  expect((await open()).installed).toMatchObject([{ elsewhere: true, removable: false }, { elsewhere: false, removable: true }])
  send({ type: 'plugin', action: 'uninstall', id: 'team@market', scope: 'project' })
  await ready(v => v.notes['team@market'])
  expect(calls().some(c => c.args.join(' ') === 'plugin uninstall --json --scope project -- team@market')).toBe(true)
  const before = calls().length
  send({ type: 'plugin', action: 'disable', id: 'team@market', scope: 'project' })
  await plugins.close('a')
  // Nothing may touch the folder of a removed account afterwards.
  const after = calls().length
  await new Promise(resolve => setTimeout(resolve, 200))
  expect(calls()).toHaveLength(after)
  expect(after - before).toBeLessThan(3)
})

it.skipIf(process.platform === 'win32')('hides passwords in marketplace addresses', async () => {
  answer({ ...claude, 'plugin marketplace list --json': { out: [{ name: 'private', source: 'git', url: 'https://me:hun@ter2@example.com/x.git' }] },
    'plugin marketplace add --json -- https://me:hunter2@example.com/y.git': { code: 1, err: 'Cannot read https://me:hunter2@example.com/y.git' } })
  const { plugins, open, send, ready } = panel()
  await open()
  expect((await ready(v => v.marketplaces)).marketplaces).toMatchObject([{ source: 'https://example.com/x.git' }])
  send({ type: 'marketplace', action: 'add', name: 'https://me:hunter2@example.com/y.git' })
  expect((await ready(v => v.notes.add)).notes.add).toEqual({ failed: true, text: 'Cannot read https://example.com/y.git' })
  plugins.dispose()
})

it.skipIf(process.platform === 'win32')('passes plugin options through stdin and does not repeat a refused value', async () => {
  const save = 'plugin configure --json --values-stdin -- demo@market'
  answer({ [save]: { code: 1, err: 'Failed', out: '{\n  "refused": { "option": "token", "message": "bad hunter2" }\n}' } })
  const cli = new PluginCli(account(), cwd, adapter, new AbortController().signal)
  await expect(cli.save('demo@market', { token: 'hunter2' })).rejects.toThrow(/^(?!.*hunter2)/)
  expect(calls().at(-1)).toEqual({ args: save.split(' '), input: '{"token":"hunter2"}' })
  answer({ [save]: { code: 1, out: { refused: { option: 'token', message: 'It takes a number.' } } } })
  await expect(cli.save('demo@market', { token: 'hunter2' })).rejects.toThrow('It takes a number.')
  answer({})
  await cli.save('demo@market', { token: 'hunter2' })
})

it.skipIf(process.platform === 'win32')('reads the lists of Codex and agy, which have fewer actions', async () => {
  const row = { pluginId: 'demo@market', name: 'demo', marketplaceName: 'market', version: '1.0.0', installed: true, enabled: false, source: { source: 'local', path: join(home, 'demo') } }
  answer({ 'plugin list --json': { out: { installed: [row], available: [] }, err: 'WARNING: proceeding' },
    'plugin list --json --available': { out: { installed: [row], available: [{ ...row, pluginId: 'new@market', name: 'new' }, { ...row, pluginId: 'no@market', installPolicy: 'NOT_AVAILABLE' }] } },
    'plugin marketplace list --json': { out: { marketplaces: [{ name: 'market', root: '/x', marketplaceSource: { sourceType: 'git', source: 'https://example.com/x.git' } }, { name: 'bundled', root: '/y' }] } } })
  const codex = panel('codex')
  const view = await codex.open()
  expect(view).toMatchObject({ scopes: false, browse: true, available: { total: 1 }, installed: [{ enabled: false, removable: true, description: 'Shows a demo' }],
    marketplaces: [{ source: 'https://example.com/x.git', removable: true, refreshable: true }, { name: 'bundled', removable: false }] })
  codex.send({ type: 'plugin', action: 'install', id: 'new@market' })
  await codex.ready(v => v.notes['new@market'])
  codex.send({ type: 'marketplace', action: 'update', name: 'market' })
  await codex.ready(v => v.notes['market:market'])
  answer({ 'plugin list --json': { out: [{ name: 'demo', enabled: true, version: '1.0.0', path: join(home, 'demo') }] } })
  const agy = panel('antigravity')
  expect(await agy.open()).toMatchObject({ browse: false, installed: [{ id: 'demo', removable: true }] })
  agy.send({ type: 'plugin', action: 'install', id: ' https://example.com/p.zip ' })
  await agy.ready(v => v.notes.add)
  const lines = calls().map(c => c.args.join(' '))
  for (const line of ['plugin add --json -- new@market', 'plugin marketplace upgrade --json -- market', 'plugin install https://example.com/p.zip']) expect(lines).toContain(line)
  codex.plugins.dispose()
  agy.plugins.dispose()
})

it('keeps what one Codex account changed when the shared configuration is copied again', () => {
  const table = (name: string, on = true) => `[plugins."${name}"]\nenabled = ${on}\n`
  const last = 'model = "x"\n' + table('shared@m') + table('gone@m') + table('off@m')
  const own = 'model = "mine"\n[marketplaces.mine]\nsource = "/a"\nitems = [\n  [1],\n  ["[plugins.no]"]\n]\n' + table('shared@m') + table('gone@m') + table('off@m', false) + table('new@mine')
  const merged = mergePlugins('model = "y"\n' + table('shared@m') + table('off@m') + '[mcp_servers.x]\ncommand = "y"\n', own, last)
  expect(merged).toBe('model = "y"\n' + table('shared@m') + '[mcp_servers.x]\ncommand = "y"\n\n[marketplaces.mine]\nsource = "/a"\n' +
    'items = [\n  [1],\n  ["[plugins.no]"]\n]\n\n' + table('off@m', false) + '\n' + table('new@mine'))
  // Uninstalled for this account only.
  expect(mergePlugins(last, 'model = "x"\n' + table('shared@m') + table('gone@m'), last)).toBe('model = "x"\n' + table('shared@m') + table('gone@m'))
  // Another spelling of the same header is not a second table.
  expect(mergePlugins("[plugins.'a@m'] # work\nenabled = true\n", '[plugins."a@m"]\nenabled = false\n', '[plugins."a@m"]\nenabled = true\n')).toBe('\n\n[plugins."a@m"]\nenabled = false\n')
  // Without a base, everything in the account is its own.
  expect(mergePlugins('model = "y"\n', table('mine@m'), '')).toBe('model = "y"\n\n' + table('mine@m'))
  // Inline tables cannot be compared, so the account keeps its file.
  const inline = '[plugins]\n"a@m" = { enabled = true }\n'
  expect(() => mergePlugins(inline, table('b@m'), '')).toThrow(/combined/)
  expect(mergePlugins(inline, table('b@m'), table('b@m'))).toBe(inline)
  // A broken header must not freeze the extension host.
  const start = performance.now()
  expect(() => mergePlugins('[mcp_servers.chrome-devtools-with-a-very-long-name-that-never-ends\n', table('b@m'), '')).toThrow()
  expect(performance.now() - start).toBeLessThan(100)
})
