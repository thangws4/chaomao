import { localEmail } from './providers/claude/email'
import { providerNames, type ProviderId } from './core/types'
import * as vscode from 'vscode'
import { AccountStore } from './core/accountStore'
import { inheritedOverrides } from './core/env'
import { Log } from './core/log'
import { homeRoot } from './core/paths'
import { shellKind, TerminalManager } from './core/terminalManager'
import { UsageService } from './core/usageService'
import { Changes } from './chat/changes'
import { LiveUsage } from './chat/liveUsage'
import { viewerScheme } from './chat/ui/viewer'
import { editorActions, installCommand, offerInstall } from './chat/editorActions'
import { SharedTree } from './chat/sharedTree'
import { ChatView, chatPanelId, chatViewId } from './chat/view'
import { accountCommands } from './accountCommands'
import { createProviders } from './providers'
import { IconTheme } from './ui/fileIcons'
import { statusBar } from './ui/statusBar'
import { sidebarStrings } from './ui/strings'
import type { ClientMessage, SortMode, StateMessage } from './ui/protocol'
import { SidebarProvider } from './ui/sidebarProvider'

const { commands, window, workspace, l10n } = vscode

/** The part of the API of the built-in Git extension that this file uses. */
interface GitRepository { state: { onDidChange: vscode.Event<void> } }
interface GitExports { getAPI(version: 1): { repositories: GitRepository[]; onDidOpenRepository: vscode.Event<GitRepository> } }

/** Runs `changed` after a commit and after other changes of a repository, also from a terminal. */
async function watchGit(changed: () => void, subscriptions: vscode.Disposable[]) {
  const git = await vscode.extensions.getExtension<GitExports>('vscode.git')?.activate()
  // Throws if the user turned Git off.
  const api = git?.getAPI(1)
  if (!api) return
  const watch = (repository: GitRepository) => { subscriptions.push(repository.state.onDidChange(changed)) }
  api.repositories.forEach(watch)
  subscriptions.push(api.onDidOpenRepository(watch))
}
const settings = () => workspace.getConfiguration('agentAccounts')

let sessions: ChatView | undefined

export async function deactivate() {
  await sessions?.dispose()
  sessions = undefined
}

export async function activate(context: vscode.ExtensionContext) {
  // VS Code can restore a 0.3 editor for which there is no longer a serializer, and pictures of a chat that are gone.
  const stale = window.tabGroups.all.flatMap(group => group.tabs).filter(tab =>
    (tab.input instanceof vscode.TabInputWebview && tab.input.viewType.endsWith('agentAccounts.chat')) ||
    (tab.input instanceof vscode.TabInputCustom && tab.input.uri.scheme === viewerScheme))
  if (stale.length) await window.tabGroups.close(stale, true)

  type Views = Awaited<ReturnType<typeof activateTrusted>>
  let views: Views | undefined
  const waiting = new Map<vscode.WebviewView, keyof Views>()
  if (workspace.isTrusted) views = await activateTrusted(context)
  else {
    context.subscriptions.push(workspace.onDidGrantWorkspaceTrust(async () => {
      views = await activateTrusted(context)
      for (const [view, name] of waiting) views[name].resolveWebviewView(view)
      waiting.clear()
    }))
  }

  function provider(name: keyof Views): vscode.WebviewViewProvider {
    if (views) return views[name]
    return {
      resolveWebviewView(view) {
        if (views) return views[name].resolveWebviewView(view)
        waiting.set(view, name)
        view.onDidDispose(() => waiting.delete(view))
        const notice = l10n.t('Trust this workspace to use {0}. CLI tools can run commands and edit files.',
          name === 'chat' ? 'Agent Chat' : 'Chaomao')
        new SidebarProvider(context.extensionUri, [], notice).resolveWebviewView(view)
      }
    }
  }
  context.subscriptions.push(
    window.registerWebviewPanelSerializer(chatPanelId, {
      async deserializeWebviewPanel(panel, state) {
        if (!workspace.isTrusted || !sessions) return panel.dispose()
        await sessions.deserializeWebviewPanel(panel, state)
      }
    }),
    window.registerWebviewViewProvider('agentAccounts.sidebar', provider('sidebar')),
    window.registerWebviewViewProvider(chatViewId, provider('chat'), { webviewOptions: { retainContextWhenHidden: true } })
  )
}

async function activateTrusted(context: vscode.ExtensionContext) {
  const log = new Log(window.createOutputChannel('Chaomao'))
  context.subscriptions.push(log)
  const emails = new Map<string, string>()
  const setEmail = (id: string, email?: string) => {
    if (email) emails.set(id, email)
    else emails.delete(id)
  }
  const providers = createProviders(message => { void window.showWarningMessage(l10n.t(message)) }, setEmail,
    () => settings().get('claude.shareConfig', true), {
      isolatedAccounts: () => settings().get('antigravity.isolatedAccounts', false),
      linkHomeEntries: () => settings().get('antigravity.linkHomeEntries', ['.gitconfig', '.config/git'])
    }, () => settings().get('codex.useDaemon', false))
  const removing = new Set<string>()
  const installed = new Map<ProviderId, boolean>()
  const probing = new Set<ProviderId>()
  function recordCli(id: ProviderId, found: boolean) {
    // Kết quả mới từ terminal hoặc CLI thắng lần dò --version còn đang chạy.
    probing.delete(id)
    installed.set(id, found)
  }
  let root: string
  let store: AccountStore
  let usage: UsageService
  let failure = l10n.t('Invalid homeRoot. Choose an absolute folder path and reload the window.')
  try {
    root = homeRoot(settings().get<string>('homeRoot'))
    failure = l10n.t('The account store is corrupt or uses an unsupported version. Check the extension version. Changes are disabled.')
    store = await AccountStore.open(context.globalState, root)
    await Promise.all(store.list().filter(a => a.provider === 'claude').map(async a => {
      setEmail(a.id, await localEmail(a.homeDir))
    }))
    if (store.quarantined) void window.showWarningMessage(l10n.t('Invalid accounts quarantined: {0}.', store.quarantined))
    failure = l10n.t('Could not start the usage service. Reload the window.')
    usage = new UsageService({
      state: context.globalState, focused: window.state.focused,
      accounts: () => store.list(), removing: id => removing.has(id),
      // Claude has no usage to poll, so check only until it is known who is signed in.
      enabled: (a, last) => workspace.isTrusted && providers.has(a.provider) &&
        (a.provider === 'claude' ? last?.status !== 'ok' : settings().get(a.provider + '.usagePolling', true)),
      intervalMinutes: () => settings().get('usage.refreshIntervalMinutes', 10),
      fetch: async (a, signal) => {
        const provider = providers.get(a.provider)
        if (!provider) return { status: 'cli_missing', accountId: a.id, windows: [], fetchedAt: Date.now() }
        const snapshot = await provider.fetchUsage(a, signal)
        if (!signal.aborted &&
            ['ok', 'not_signed_in', 'not_eligible', 'token_expired', 'cli_missing'].includes(snapshot.status)) {
          recordCli(a.provider, snapshot.status !== 'cli_missing')
        }
        const last = a.provider === 'claude' && snapshot.status === 'ok' ? usage.get(a.id) : undefined
        return last?.windows.length ? { ...snapshot, windows: last.windows, fetchedAt: last.fetchedAt } : snapshot
      },
      onError: message => log.write(message),
      onCacheError: () => { void window.showWarningMessage(l10n.t('Could not read or save some cached usage data.')) }
    })
  } catch {
    const report = async () => {
      const action = l10n.t('Open settings')
      if (await window.showErrorMessage(failure, action) === action) {
        await commands.executeCommand('workbench.action.openSettings', 'agentAccounts.homeRoot')
      }
    }
    const errorView = new SidebarProvider(context.extensionUri, [], failure)
    for (const name of ['openChat', 'chat.sendSelection', 'chat.resume', 'chat.openInEditor', 'chat.openInWindow', 'chat.openInSideBar', 'chat.fix', 'chat.fixTest', 'chat.addCell', 'chat.resolveConflicts', 'openTerminal', 'refresh', 'addAccount', 'sort', 'remove']) {
      context.subscriptions.push(commands.registerCommand('agentAccounts.' + name, report))
    }
    void report()
    return { sidebar: errorView, chat: errorView }
  }
  const lifetime = new AbortController()
  const identities = new Map<string, { controller: AbortController, done: Promise<void> }>()
  const refreshIdentity = async (id: string) => {
    const account = store.get(id)
    const adapter = account && providers.get(account.provider)
    if (!account || !adapter || removing.has(id)) return
    const previous = identities.get(id)
    previous?.controller.abort()
    const request = new AbortController()
    const done = (async () => {
      await previous?.done
      if (request.signal.aborted) return
      const identity = await adapter.readIdentity(account, request.signal)
      if (request.signal.aborted || !store.get(id)) return
      if (account.provider === 'claude' && identity?.email !== emails.get(id)) {
        // The saved limits belong to the account that was signed in before.
        live.delete(id)
        usage.forget(id)
      }
      setEmail(id, identity?.email)
      await store.update(id, { identity: identity ? { plan: identity.plan } : undefined })
    })().catch(() => log.write('Could not read account information after sign-in'))
    identities.set(id, { controller: request, done })
    try { await done }
    finally { if (identities.get(id)?.controller === request) identities.delete(id) }
    if (!request.signal.aborted) usage.afterLogin(id)
  }
  const manager = new TerminalManager<vscode.Terminal>({
    shell: () => vscode.env.shell,
    reuse: () => settings().get('terminal.reuseExisting', true),
    column: names => window.tabGroups.all.find(group => group.tabs.some(tab =>
      tab.input instanceof vscode.TabInputTerminal && names.has(tab.label)
    ))?.viewColumn ?? vscode.ViewColumn.Beside,
    create: (name, env, viewColumn, cwd) => {
      const file = window.activeTextEditor?.document.uri
      const folder = (file && workspace.getWorkspaceFolder(file)) ?? workspace.workspaceFolders?.[0]
      return window.createTerminal({
        name, env, cwd: cwd ?? folder?.uri, isTransient: true, location: { viewColumn, preserveFocus: false },
        iconPath: new vscode.ThemeIcon('terminal'), color: new vscode.ThemeColor('terminal.ansiCyan')
      })
    },
    onIntegration: listener => window.onDidChangeTerminalShellIntegration(e => listener(e.terminal)),
    onEnd: listener => window.onDidEndTerminalShellExecution(e => listener(e.terminal, e.execution)),
    onClose: listener => window.onDidCloseTerminal(listener)
  }, id => { if (store.get(id)) usage.terminalClosed(id) }, refreshIdentity)

  const showGuide = async () => {
    // vsce đóng gói README.md thành readme.md trên Linux.
    const files = await workspace.fs.readDirectory(context.extensionUri)
    const readme = files.find(([name]) => name.toLowerCase() === 'readme.md')
    if (!readme) throw new Error('README not found')
    await commands.executeCommand('markdown.showPreview', vscode.Uri.joinPath(context.extensionUri, readme[0]))
  }
  const live = new LiveUsage()
  const snapshotFor = (id: string) => live.snapshot(id, usage.get(id))
  const chat = sessions = new ChatView(context, () => store.list().filter(a => !removing.has(a.id)), providers,
    (line, always) => { if (always || settings().get('chat.logTraffic', false)) log.write(line) },
    (id, resume) => { void run(resume ? 'openTerminal' : 'login', id, true, resume) },
    (id, value) => {
      live.report(id, value)
      const snapshot = store.get(id)?.provider === 'claude' && value.windows ? snapshotFor(id) : undefined
      if (snapshot) usage.record(id, snapshot)
      update()
    }, snapshotFor)
  const changes: Changes = new Changes(context.extensionUri, (edit, position) => chat.openChange(edit, position), names => icons.get(names))
  const icons = new IconTheme(() => changes.post())
  context.subscriptions.push(chat, icons)
  const run = accountCommands({
    closeChat: id => chat.closeAccount(id),
    store, root, manager, usage, providers, signal: lifetime.signal, removing, log, refreshIdentity,
    async cancelIdentity(id) {
      const current = identities.get(id)
      current?.controller.abort()
      await current?.done
    },
    onRemoved: id => { emails.delete(id); live.delete(id) },
    onCliDetected(id, found) {
      if (lifetime.signal.aborted) return
      recordCli(id, found)
      sidebar.update()
    },
    showGuide
  })
  const cli = { claude: 'claude', codex: 'codex', antigravity: 'agy' }
  const install = {
    claude: 'https://code.claude.com/docs/en/setup',
    codex: 'https://developers.openai.com/codex/cli/',
    antigravity: 'https://antigravity.google/docs/cli/'
  }
  const sortKey = 'agentAccounts.sort.v1'
  const state = (): StateMessage => {
    const usageById: StateMessage['usage'] = {}
    const accounts = store.list().map(a => {
      const snapshot = snapshotFor(a.id)
      if (snapshot) usageById[a.id] = { ...snapshot, message: snapshot.message && l10n.t(snapshot.message) }
      const signedOut = snapshot?.status === 'not_signed_in'
      return {
        id: a.id, label: a.label, provider: a.provider, isSystemDefault: a.isSystemDefault,
        email: signedOut ? undefined : emails.get(a.id), plan: signedOut ? undefined : snapshot?.plan ?? live.plan(a.id) ?? a.identity?.plan,
        running: chat.isRunning(a.id), terminals: manager.terminals(a.id).length, loading: usage.isLoading(a.id)
      }
    })
    return {
      type: 'state', accounts, usage: usageById, now: Date.now(), intervalMs: usage.interval(),
      defaultOpenMode: settings().get('defaultOpenMode') === 'terminal' ? 'terminal' : 'chat',
      sort: context.globalState.get<SortMode>(sortKey) === 'quota' ? 'quota' : 'manual',
      providers: [...providers].map(([id, adapter]) => {
        const warning = adapter.isolationWarning?.()
        return { id, name: providerNames[id], cli: cli[id], installed: installed.get(id),
          shared: adapter.isolation === 'shared-switch', warning: warning && l10n.t(warning) }
      })
    }
  }
  const bar = statusBar(state, () => window.activeTerminal && manager.owner(window.activeTerminal))
  const sidebar = new SidebarProvider(context.extensionUri, inheritedOverrides(process.env), undefined, state,
    message => { void dispatch(message) })
  const update = () => { sidebar.update(); bar.update(); chat.refresh() }
  let detection: Promise<void> | undefined
  function detect() {
    detection ??= Promise.all([...providers].map(async ([id, provider]) => {
      probing.add(id)
      const result = await provider.detectCli(lifetime.signal).catch(() => null)
      if (probing.delete(id) && !lifetime.signal.aborted) installed.set(id, !!result)
    })).then(() => { if (!lifetime.signal.aborted) sidebar.update() }).finally(() => { detection = undefined })
    return detection
  }
  async function dispatch(message: ClientMessage) {
    try {
      switch (message.type) {
        case 'focus': case 'ready': return
        case 'guide': return await showGuide()
        case 'install': {
          const command = installCommand(message.provider, shellKind(vscode.env.shell))
          if (command) return offerInstall(command, providerNames[message.provider])
          return await vscode.env.openExternal(vscode.Uri.parse(install[message.provider]))
        }
        case 'reorder':
          if (state().sort === 'manual') await store.reorder(message.ids)
          return
        case 'sort': {
          const strings = sidebarStrings()
          const choice = await window.showQuickPick([
            { label: strings.manual, mode: 'manual' }, { label: strings.quota, mode: 'quota' }
          ], { title: strings.sort })
          if (choice) {
            await context.globalState.update(sortKey, choice.mode)
            sidebar.update()
          }
          return
        }
        case 'addAccount': return await run('addAccount')
        case 'refresh':
          if (!message.accountId) void detect()
          return await run('refresh', message.accountId)
        case 'openChat': return await chat.open(message.accountId)
        case 'openTerminal': return await run('openTerminal', message.accountId, message.newTab)
        default: return await run(message.type, message.accountId)
      }
    } catch {
      void window.showErrorMessage(l10n.t('Could not complete the action. Try again.'))
    }
  }
  void detect()
  const syncContext = () => {
    void commands.executeCommand('setContext', 'agentAccounts.hasAccounts', !!store.list().length)
  }
  syncContext()
  void watchGit(() => { void changes.check() }, context.subscriptions).catch(() => {})
  context.subscriptions.push(
    usage, manager, bar, { dispose: () => {
      lifetime.abort()
      for (const request of identities.values()) request.controller.abort()
    } },
    window.registerWebviewViewProvider('agentAccounts.changes', changes),
    chat.onTranscripts(parts => {
      changes.update(parts)
    }),
    chat.onActivity(() => sidebar.update()),
    chat.onTurnEnded(id => usage.turnEnded(id)),
    usage.onDidChange(update),
    store.onDidChange(update),
    manager.onDidChange(update),
    store.onDidChange(() => { usage.schedule(); syncContext() }),
    window.onDidChangeActiveTerminal(t => { manager.activeChanged(t); bar.update() }),
    window.onDidChangeWindowState(event => usage.setFocused(event.focused)),
    workspace.onDidChangeConfiguration(event => {
      if (event.affectsConfiguration('agentAccounts')) { usage.schedule(); update() }
    }),
    ...editorActions(chat),
    window.onDidChangeActiveTextEditor(() => chat.editorChanged()),
    window.onDidChangeTextEditorSelection(() => chat.editorChanged()),
    workspace.onDidSaveTextDocument(({ uri }) => {
      if (['file', 'vscode-remote'].includes(uri.scheme)) SharedTree.saved(uri.fsPath)
      chat.editorChanged()
    }),
    commands.registerCommand('agentAccounts.chat.sendSelection', () => chat.sendSelection()),
    ...([['previousChange', -1], ['nextChange', 1]] as const).map(([name, by]) =>
      commands.registerCommand('agentAccounts.' + name, (uri = window.activeTextEditor?.document.uri) =>
        changes.step(uri instanceof vscode.Uri ? chat.editAt(uri) : undefined, by))),
    commands.registerCommand('agentAccounts.chat.openInEditor', () => chat.place('editor')),
    commands.registerCommand('agentAccounts.chat.openInWindow', () => chat.place('window')),
    commands.registerCommand('agentAccounts.chat.openInSideBar', () => chat.place('side')),
    commands.registerCommand('agentAccounts.chat.resume', () => chat.resume()),
    commands.registerCommand('agentAccounts.openChat', (id?: unknown) => chat.open(typeof id === 'string' ? id : undefined)),
    commands.registerCommand('agentAccounts.sort', () => dispatch({ type: 'sort' })),
    commands.registerCommand('agentAccounts.refresh', (id?: unknown) =>
      dispatch({ type: 'refresh', accountId: typeof id === 'string' ? id : undefined })),
    ...(['addAccount', 'openTerminal', 'remove'] as const).map(action =>
      commands.registerCommand('agentAccounts.' + action, (id?: unknown) =>
        run(action, typeof id === 'string' ? id : undefined)))
  )

  if (context.extensionMode !== vscode.ExtensionMode.Development) return { sidebar, chat }
  await commands.executeCommand('setContext', 'agentAccounts.development', true)
  context.subscriptions.push(commands.registerCommand('agentAccounts.openTestTerminal', async () => {
    const terminals = manager.terminals('dev')
    const create = l10n.t('Open new terminal')
    const choice = terminals.length ? await window.showQuickPick([create, ...terminals.map(t => t.name)]) : create
    if (!choice) return
    const existing = terminals.find(t => t.name === choice)
    if (existing) return existing.show()
    // F5 đặt biến ở Extension Host. Chỉ in kết quả kiểm tra, không in giá trị.
    await manager.create('dev', 'Agent Test ' + Date.now(), { AGENT_ACCOUNTS_TEST: null },
      ['node', '-e', "console.log('AGENT_ACCOUNTS_TEST' in process.env ? 'FAIL' : 'PASS')"])
  }))
  return { sidebar, chat }
}
