import { readFile, realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { l10n } from 'vscode'
import { exec } from '../core/exec'
import type { Account, ProviderAdapter, ProviderId } from '../core/types'
import { writeCodexConfig } from '../providers/codex/appServerClient'
import { display } from './patch'
import { displayText } from './preview'
import type { AvailablePlugin, Marketplace, PluginItem, PluginMessage, PluginNote, PluginsView } from './ui/protocol'

const files: Record<ProviderId, string> = { claude: 'claude', codex: 'codex', antigravity: 'agy' }
/** How many matches of the marketplaces the panel shows. */
const shownMatches = 40

type Json = Record<string, unknown>
const object = (value: unknown): value is Json => !!value && typeof value === 'object' && !Array.isArray(value)
const list = (value: unknown) => Array.isArray(value) ? value.filter(object) : []
const text = (value: unknown) => typeof value === 'string' && value ? value : undefined
const label = (value: unknown, limit = 400) => {
  const found = text(value)
  return found && display(found.length > limit ? found.slice(0, limit) + '…' : found)
}
// Every ID goes to a command line, so it can never look like an option.
const safeId = (value: unknown): value is string => typeof value === 'string' && /^[\w@.][\w@.:/+-]{0,255}$/.test(value)
/** URLs can carry a password. */
const address = (value: string) => displayText(value).replace(/(\/\/)[^\s/]+@/g, '$1')
const nameOf = (id: string) => id.split('@')[0]

function parse(stdout: string): unknown {
  const start = stdout.search(/[[{]/)
  if (start < 0) throw new Error('The CLI returned no data.')
  return JSON.parse(stdout.slice(start))
}

/** The last line of a command with --json, after any progress lines. */
function reply(stdout: string): Json | undefined {
  try {
    const value: unknown = JSON.parse(stdout.trimEnd().split('\n').at(-1) ?? '')
    if (object(value)) return value
  } catch { /* not a JSON reply */ }
}

/** A marketplace wants to run this command to fetch a plugin. */
export interface DeclaredCommand { command: string; url?: string; sha256: string }

export class PluginError extends Error {
  constructor(message: string, readonly declared?: DeclaredCommand) { super(message) }
}

function failure({ stdout, stderr }: { stdout: string; stderr: string }) {
  const answer = reply(stdout)
  const shown = answer?.shownCommand
  const lines = (stderr || stdout).split('\n').map(line => line.trim()).filter(line => line && !/^WARNING:/.test(line))
  const message = text(answer?.message) ?? lines.slice(-3).join('\n').replace(/^(?:Error:|✘)\s*/, '')
  return new PluginError(address(message).slice(0, 600) || l10n.t('The CLI could not finish this.'),
    object(shown) && text(shown.command) && /^[0-9a-f]{64}$/.test(String(shown.sha256))
      ? { command: String(shown.command), url: text(shown.archiveUrl), sha256: String(shown.sha256) } : undefined)
}

async function description(folder: unknown) {
  if (!text(folder)) return
  for (const name of ['.claude-plugin/plugin.json', '.codex-plugin/plugin.json', 'plugin.json']) {
    try {
      const path = join(String(folder), name)
      if ((await stat(path)).size > 256 * 1024) return
      const manifest: unknown = JSON.parse(await readFile(path, 'utf8'))
      if (object(manifest)) return label(manifest.description)
    } catch { /* try the next place */ }
  }
}

/** Runs the plugin commands of one account's CLI in one folder. */
export class PluginCli {
  constructor(readonly account: Account, readonly cwd: string, private readonly adapter: ProviderAdapter, private readonly signal: AbortSignal) {}

  get provider() { return this.account.provider }

  /** Processes that can still write to the folder of the account. */
  private readonly active = new Set<Promise<unknown>>()
  private track<T>(task: Promise<T>) {
    this.active.add(task)
    void task.catch(() => {}).finally(() => this.active.delete(task))
    return task
  }

  /** Resolves when nothing of this account runs any more. */
  async stopped() { await Promise.allSettled(this.active) }

  private env() { return this.adapter.env(this.account, 'process') }

  private async execute(args: string[], timeoutMs: number, input?: string) {
    try {
      return await this.track(exec(files[this.provider], ['plugin', ...args], { env: this.env(), cwd: this.cwd, signal: this.signal, timeoutMs, input }))
    } catch (error) {
      const reason = error instanceof Error ? error.message : ''
      throw new PluginError(reason === 'ENOENT' ? l10n.t('Could not find the CLI in PATH.') :
        reason === 'Timeout' ? l10n.t('The CLI took too long to answer.') : l10n.t('The CLI could not finish this.'))
    }
  }

  private async run(args: string[], timeoutMs = 30_000) {
    const result = await this.execute(args, timeoutMs)
    if (result.code !== 0) throw failure(result)
    return result.stdout
  }

  prepare() {
    this.signal.throwIfAborted()
    return this.track(this.adapter.prepareHome(this.account))
  }

  /** The folder that holds the plugins. Accounts that share their configuration get the same one. */
  async root() {
    const { provider, account: { homeDir } } = this
    const folder = provider === 'claude' ? join(homeDir ?? join(homedir(), '.claude'), 'plugins') :
      provider === 'codex' ? homeDir ?? join(homedir(), '.codex') : homeDir ?? homedir()
    const path = await realpath(folder).catch(() => folder)
    return { path, shared: !!homeDir && provider === 'claude' && path !== await realpath(homeDir).then(home => join(home, 'plugins'), () => folder) }
  }

  async installed(): Promise<PluginItem[]> {
    const value = parse(await this.run(['list', '--json']))
    const rows = list(this.provider === 'codex' && object(value) ? value.installed : value)
    return (await Promise.all(rows.map(row => this.item(row)))).filter(item => !!item)
  }

  private async item(row: Json): Promise<PluginItem | undefined> {
    const id = row.id ?? row.pluginId ?? row.name
    if (!safeId(id)) return
    const base = { id, name: nameOf(id), enabled: row.enabled !== false, version: row.version === 'unknown' ? undefined : label(row.version, 40) }
    if (this.provider !== 'claude') {
      const source = object(row.source) && row.source.source === 'local' ? row.source.path : undefined
      return { ...base, removable: true, description: await description(row.path ?? source) }
    }
    if (id.endsWith('@builtin')) {
      // The official client hides this one too, because its own dialogs need it.
      if (id === 'cc-plugin-verbs@builtin') return
      return { ...base, version: undefined, builtin: true, name: label(row.displayName, 80) ?? base.name.replace(/^cc-plugin-/, ''),
        description: label(row.summary), locked: row.lock === 'on' || row.lock === 'off' || row.scope === 'managed' }
    }
    const scope = text(row.scope)
    const real = (path: string) => realpath(path).catch(() => resolve(path))
    const elsewhere = !!text(row.projectPath) && await real(String(row.projectPath)) !== await real(this.cwd)
    const own = scope === 'user' || scope === 'project' || scope === 'local'
    return { ...base, scope, elsewhere, locked: scope === 'managed', removable: own && !elsewhere, updatable: own && !elsewhere,
      configurable: row.hasUserConfig === true && !elsewhere, description: await description(row.installPath),
      errors: Array.isArray(row.errors) ? row.errors.flatMap(e => label(e) ?? []).slice(0, 3) : undefined }
  }

  async available(): Promise<AvailablePlugin[]> {
    const value = parse(await this.run(['list', '--json', '--available'], 120_000))
    return list(object(value) && value.available).flatMap(row => {
      const { pluginId: id } = row
      if (!safeId(id) || row.installPolicy === 'NOT_AVAILABLE') return []
      return [{ id, name: label(row.name, 80) ?? nameOf(id), description: label(row.description), marketplace: label(row.marketplaceName, 80) ?? '',
        installs: typeof row.installCount === 'number' ? row.installCount : undefined }]
    }).sort((a, b) => (b.installs ?? 0) - (a.installs ?? 0))
  }

  async marketplaces(): Promise<Marketplace[]> {
    const value = parse(await this.run(['marketplace', 'list', '--json']))
    return list(this.provider === 'codex' && object(value) ? value.marketplaces : value).flatMap(row => {
      if (!safeId(row.name)) return []
      const origin = object(row.marketplaceSource) ? row.marketplaceSource : row
      // Marketplaces that come with Codex have no source of their own.
      const own = this.provider === 'claude' || object(row.marketplaceSource)
      return [{ name: row.name, source: address(text(origin.repo) ?? text(origin.url) ?? text(origin.path) ?? text(origin.package) ??
        (own ? text(origin.source) : undefined) ?? ''), removable: own, refreshable: this.provider === 'claude' || origin.sourceType === 'git' }]
    })
  }

  async install(id: string, scope?: string, accept?: string): Promise<PluginNote> {
    if (this.provider === 'claude') {
      const answer = reply(await this.run(['install', '--json', '--scope', scope ?? 'user', ...(accept ? ['--accept-command', accept] : []), '--', id], 300_000))
      return { text: answer?.unsetOptionCount ? l10n.t('Installed. It has options to set.') : l10n.t('Installed.') }
    }
    await this.run(this.provider === 'codex' ? ['add', '--json', '--', id] : ['install', id], 300_000)
    return { text: l10n.t('Installed.') }
  }

  async uninstall(id: string, scope?: string, keep?: boolean): Promise<PluginNote> {
    await this.run(this.provider === 'claude' ? ['uninstall', '--json', '--scope', scope ?? 'user', ...(keep ? ['--keep-data'] : []), '--', id] :
      this.provider === 'codex' ? ['remove', '--json', '--', id] : ['uninstall', id], 120_000)
    return { text: l10n.t('Uninstalled {0}.', nameOf(id)) }
  }

  async toggle(id: string, on: boolean, scope?: string): Promise<PluginNote> {
    // Codex has no command for this. Its app server writes the setting.
    if (this.provider === 'codex') await this.track(writeCodexConfig(this.env(), this.signal, `plugins.${JSON.stringify(id)}.enabled`, on))
    else await this.run([on ? 'enable' : 'disable', ...(this.provider === 'claude' ? ['--json', ...(scope ? ['--scope', scope] : []), '--'] : []), id], 120_000)
    return { text: on ? l10n.t('Turned on.') : l10n.t('Turned off.') }
  }

  async update(id: string, scope?: string, accept?: string): Promise<PluginNote> {
    const answer = reply(await this.run(['update', '--json', '--scope', scope ?? 'user', ...(accept ? ['--accept-command', accept] : []), '--', id], 300_000))
    if (answer?.updateOutcome === 'up_to_date') return { text: l10n.t('Already up to date.'), unchanged: true }
    if (answer?.updateOutcome === 'skipped') return { text: label(answer.message) ?? l10n.t('Not updated.'), unchanged: true }
    const version = label(answer?.newVersion, 40)
    return { text: version ? l10n.t('Updated to {0}.', version) : l10n.t('Updated.') }
  }

  async marketplace(action: 'add' | 'remove' | 'update', name: string): Promise<PluginNote> {
    const claude = this.provider === 'claude'
    await this.run(['marketplace', claude || action !== 'update' ? action : 'upgrade', '--json', '--', name], 150_000)
    return action === 'add' ? { text: l10n.t('Marketplace added.'), unchanged: true } :
      action === 'update' ? { text: l10n.t('Marketplace refreshed.'), unchanged: true } : { text: l10n.t('Removed {0}.', display(name)) }
  }

  async options(id: string) { return parse(await this.run(['configure', '--json', '--', id], 120_000)) }

  async save(id: string, values: Record<string, string>) {
    const result = await this.execute(['configure', '--json', '--values-stdin', '--', id], 120_000, JSON.stringify(values))
    if (result.code === 0) return
    let reason: string | undefined
    try {
      const answer = parse(result.stdout)
      reason = object(answer) && object(answer.refused) ? text(answer.refused.message) : undefined
    } catch { /* the reply has no reason */ }
    // Never show output that repeats a value, because it can be a secret.
    throw new PluginError(reason && !Object.values(values).some(value => value && [value, JSON.stringify(value).slice(1, -1)].some(shown => reason.includes(shown))) ? displayText(reason) :
      l10n.t('The plugin did not accept this value.'))
  }
}

interface Store {
  cli: PluginCli
  account: string
  lifetime: AbortController
  root: string
  shared: boolean
  installed?: PluginItem[]
  available?: AvailablePlugin[]
  marketplaces?: Marketplace[]
  error?: string
  busy: Set<string>
  notes: Map<string, PluginNote>
  loads: number
}

export interface PluginOptions { read(): Promise<unknown>; save(values: Record<string, string>): Promise<void> }

export interface PluginHost {
  adapter(account: Account): ProviderAdapter | undefined
  post(tab: string, view: PluginsView): void
  /** Asks before a marketplace runs its own command. */
  allow(id: string, command: DeclaredCommand): Promise<boolean>
  /** Shows the options of a plugin. True means that something was saved. */
  configure(id: string, options: PluginOptions): Promise<boolean>
}

/** What the plugins panel shows. The panel belongs to one conversation at a time. */
export class Plugins {
  private readonly stores = new Map<string, Store>()
  private readonly changes = new Map<string, number>()
  private disposed = false
  private shown?: { tab: string; store: Store; query: string; since: number }
  // The CLIs rewrite whole settings files, so changes run one at a time.
  private tail: Promise<unknown> = Promise.resolve()

  constructor(private readonly host: PluginHost) {}

  receive(m: PluginMessage, account: Account, cwd: string, since: number) {
    const store = this.store(account, cwd)
    if (!store) return
    this.shown = { tab: m.tab, store, query: m.type === 'plugins' ? m.query : this.shown?.tab === m.tab ? this.shown.query : '', since }
    if (m.type === 'plugins') {
      if (m.reload) { store.notes.clear(); void this.load(store) }
      return this.post()
    }
    const { cli } = store
    if (m.type === 'marketplace') {
      if (m.action !== 'add' && !store.marketplaces?.some(item => item.name === m.name)) return
      return this.act(store, m.action === 'add' ? 'add' : 'market:' + m.name, () => cli.marketplace(m.action, m.name.trim()), m.action !== 'add')
    }
    const { id, scope, action } = m
    // agy has no list to choose from: the user types a plugin, a folder or a URL.
    if (action === 'install') {
      const typed = cli.provider === 'antigravity'
      if (!typed && !store.available?.some(p => p.id === id)) return
      return this.act(store, typed ? 'add' : id, () => this.accepting(id, accept => cli.install(id.trim(), scope, accept)))
    }
    const item = store.installed?.find(p => p.id === id && p.scope === scope && !p.elsewhere)
    if (!item || (item.locked && action !== 'configure')) return
    switch (action) {
      case 'enable': case 'disable': return this.act(store, id, () => this.queue(() => cli.toggle(id, action === 'enable', scope)))
      case 'uninstall': return item.removable && this.act(store, id, () => this.queue(() => cli.uninstall(id, scope, m.keep)))
      case 'update': return item.updatable && this.act(store, id, () => this.accepting(id, accept => cli.update(id, scope, accept)))
      case 'configure': return item.configurable && this.act(store, id, async () =>
        await this.host.configure(id, { read: () => cli.options(id), save: values => this.queue(() => cli.save(id, values)) }) ? { text: l10n.t('Options saved.') } : undefined)
    }
  }

  private store(account: Account, cwd: string) {
    const key = JSON.stringify([account.provider, account.id, account.homeDir, cwd])
    let store = this.stores.get(key)
    const adapter = this.host.adapter(account)
    if (!store && adapter) {
      const lifetime = new AbortController()
      store = { cli: new PluginCli(account, cwd, adapter, lifetime.signal), account: account.id, lifetime, root: key, shared: false, busy: new Set(), notes: new Map(), loads: 0 }
      this.stores.set(key, store)
    }
    return store
  }

  private queue<T>(work: () => Promise<T>) {
    const task = this.tail.then(work)
    this.tail = task.catch(() => {})
    return task
  }

  private async accepting(id: string, work: (accept?: string) => Promise<PluginNote>) {
    try { return await this.queue(() => work()) }
    catch (error) {
      if (!(error instanceof PluginError) || !error.declared) throw error
      const { declared } = error
      if (!await this.host.allow(id, declared)) return
      return this.queue(() => work(declared.sha256))
    }
  }

  private act(store: Store, key: string, work: () => Promise<PluginNote | undefined>, queued = false) {
    if (!store.busy.has(key)) void this.change(store, key, work, queued)
  }

  private async change(store: Store, key: string, work: () => Promise<PluginNote | undefined>, queued: boolean) {
    store.busy.add(key)
    store.notes.clear()
    this.post()
    try {
      const note = await (queued || key === 'add' && store.cli.provider !== 'antigravity' ? this.queue(work) : work())
      if (note) {
        store.notes.set(key, note)
        if (!note.unchanged) this.changes.set(store.root, Date.now())
        await this.load(store)
      }
    } catch (error) {
      store.notes.set(key, { text: error instanceof PluginError ? error.message : l10n.t('The CLI could not finish this.'), failed: true })
      // Some commands fail after they changed a part.
      await this.load(store)
    } finally {
      store.busy.delete(key)
      this.post()
    }
  }

  private async load(store: Store) {
    const { cli } = store
    if (store.lifetime.signal.aborted) return
    const turn = ++store.loads
    const keep = <K extends 'installed' | 'available' | 'marketplaces'>(key: K, value: Store[K]) => {
      if (turn !== store.loads || store.lifetime.signal.aborted) return
      store[key] = value
      this.post()
    }
    try {
      await cli.prepare()
      const { path, shared } = await cli.root()
      store.root = cli.provider + ':' + path
      store.shared = shared
      const browse = cli.provider !== 'antigravity'
      await Promise.all([
        cli.installed().then(items => keep('installed', items)),
        browse && cli.marketplaces().then(items => keep('marketplaces', items)),
        browse && cli.available().then(items => keep('available', items))
      ])
      if (turn === store.loads) store.error = undefined
    } catch (error) {
      if (turn === store.loads) store.error = error instanceof PluginError ? error.message : l10n.t('Could not read the plugins.')
    }
    this.post()
  }

  private post() {
    if (!this.shown || this.disposed) return
    const { tab, store, query, since } = this.shown
    const { cli, installed, marketplaces, error, busy, notes, shared } = store
    const ids = new Set(installed?.filter(p => !p.elsewhere).map(p => p.id))
    const words = query.toLowerCase().split(/\s+/).filter(Boolean)
    const matches = store.available?.filter(p => !ids.has(p.id) && words.every(word =>
      (p.name + ' ' + (p.description ?? '') + ' ' + p.marketplace).toLowerCase().includes(word)))
    // A match in the name is a better match than one in the description.
    if (matches && words.length) {
      const named = (p: AvailablePlugin) => Number(words.every(word => p.name.toLowerCase().includes(word)))
      matches.sort((a, b) => named(b) - named(a))
    }
    this.host.post(tab, {
      query, installed, marketplaces, error, shared, busy: [...busy], notes: Object.fromEntries(notes), scopes: cli.provider === 'claude',
      browse: cli.provider !== 'antigravity', available: matches && { items: matches.slice(0, shownMatches), total: matches.length },
      restart: (this.changes.get(store.root) ?? 0) > since
    })
  }

  /** The account goes away, together with its folder. */
  async close(account: string) {
    const closing = [...this.stores].filter(([, store]) => store.account === account)
    for (const [key, store] of closing) {
      this.stores.delete(key)
      store.lifetime.abort()
      if (this.shown?.store === store) this.shown = undefined
    }
    await Promise.all(closing.map(([, store]) => store.cli.stopped()))
  }

  dispose() {
    this.disposed = true
    for (const { lifetime } of this.stores.values()) lifetime.abort()
  }
}
