import { localEmail } from './providers/claude/credentials'
import { providerNames } from './core/types'
import * as vscode from 'vscode'
import { AccountStore } from './core/accountStore'
import { inheritedOverrides } from './core/env'
import { Log } from './core/log'
import { homeRoot } from './core/paths'
import { TerminalManager } from './core/terminalManager'
import { UsageService } from './core/usageService'
import { accountCommands } from './accountCommands'
import { createProviders } from './providers'
import { SidebarProvider } from './ui/sidebarProvider'

const { commands, window, workspace, l10n } = vscode
const settings = () => workspace.getConfiguration('agentAccounts')

export async function activate(context: vscode.ExtensionContext) {
  const log = new Log(window.createOutputChannel('Agent Accounts'))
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
    })
  const removing = new Set<string>()
  let root: string
  let store: AccountStore
  let usage: UsageService
  let failure = l10n.t('homeRoot không hợp lệ. Chọn thư mục tuyệt đối rồi tải lại cửa sổ.')
  try {
    root = homeRoot(settings().get<string>('homeRoot'))
    failure = l10n.t('Kho tài khoản bị hỏng hoặc phiên bản chưa hỗ trợ. Kiểm tra phiên bản extension. Đã khóa ghi.')
    store = await AccountStore.open(context.globalState, root)
    await Promise.all(store.list().filter(a => a.provider === 'claude').map(async a => {
      setEmail(a.id, await localEmail(a.homeDir))
    }))
    if (store.quarantined) void window.showWarningMessage(l10n.t('Đã cách ly {0} tài khoản hỏng.', store.quarantined))
    failure = l10n.t('Không thể khởi tạo dịch vụ hạn mức. Hãy tải lại cửa sổ.')
    usage = new UsageService({
      state: context.globalState, focused: window.state.focused,
      accounts: () => store.list(), removing: id => removing.has(id),
      enabled: a => providers.has(a.provider) && settings().get(a.provider + '.usagePolling', true),
      intervalMinutes: () => settings().get('usage.refreshIntervalMinutes', 10),
      fetch: async (a, signal, manual) => providers.get(a.provider)?.fetchUsage(a, signal, manual) ?? {
        status: 'cli_missing', accountId: a.id, windows: [], fetchedAt: Date.now()
      },
      onError: message => log.write(message),
      onCacheError: () => { void window.showWarningMessage(l10n.t('Không thể đọc hoặc lưu một phần bộ nhớ đệm hạn mức.')) }
    })
  } catch {
    const report = async () => {
      const action = l10n.t('Mở cài đặt')
      if (await window.showErrorMessage(failure, action) === action) {
        await commands.executeCommand('workbench.action.openSettings', 'agentAccounts.homeRoot')
      }
    }
    context.subscriptions.push(window.registerWebviewViewProvider('agentAccounts.sidebar',
      new SidebarProvider(context.extensionUri, [], failure)))
    for (const name of ['openTerminal', 'refresh', 'addAccount', 'sort', 'remove']) {
      context.subscriptions.push(commands.registerCommand('agentAccounts.' + name, report))
    }
    void report()
    return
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
      setEmail(id, identity?.email)
      await store.update(id, { identity: identity ? { plan: identity.plan } : undefined })
    })().catch(() => log.write('Không đọc được thông tin sau đăng nhập'))
    identities.set(id, { controller: request, done })
    try { await done }
    finally { if (identities.get(id)?.controller === request) identities.delete(id) }
    if (!request.signal.aborted) await usage.afterLogin(id)
  }
  const manager = new TerminalManager<vscode.Terminal>({
    shell: () => vscode.env.shell,
    reuse: () => settings().get('terminal.reuseExisting', true),
    column: names => window.tabGroups.all.find(group => group.tabs.some(tab =>
      tab.input instanceof vscode.TabInputTerminal && names.has(tab.label)
    ))?.viewColumn ?? vscode.ViewColumn.Beside,
    create: (name, env, viewColumn) => {
      const file = window.activeTextEditor?.document.uri
      const folder = (file && workspace.getWorkspaceFolder(file)) ?? workspace.workspaceFolders?.[0]
      return window.createTerminal({
        name, env, cwd: folder?.uri, isTransient: true, location: { viewColumn, preserveFocus: false },
        iconPath: new vscode.ThemeIcon('terminal'), color: new vscode.ThemeColor('terminal.ansiCyan')
      })
    },
    onIntegration: listener => window.onDidChangeTerminalShellIntegration(e => listener(e.terminal)),
    onEnd: listener => window.onDidEndTerminalShellExecution(e => listener(e.terminal, e.execution)),
    onClose: listener => window.onDidCloseTerminal(listener)
  }, id => { if (store.get(id)) usage.terminalClosed(id) }, refreshIdentity)

  const run = accountCommands({
    store, root, manager, usage, providers, signal: lifetime.signal, removing, log, refreshIdentity,
    async cancelIdentity(id) {
      const current = identities.get(id)
      current?.controller.abort()
      await current?.done
    },
    onRemoved: id => emails.delete(id),
    async showGuide() {
      const file = vscode.Uri.joinPath(context.extensionUri, 'README.md')
      await commands.executeCommand('markdown.showPreview', file)
    }
  })
  const sidebar = new SidebarProvider(context.extensionUri, inheritedOverrides(process.env), undefined,
    () => store.list().map(a => {
      const snapshot = usage.get(a.id)
      return {
        id: a.id, label: a.label, provider: providerNames[a.provider],
        email: snapshot?.status === 'not_signed_in' ? undefined : emails.get(a.id),
        plan: snapshot?.status === 'not_signed_in' ? undefined : a.identity?.plan,
        terminals: manager.terminals(a.id).length, loading: usage.isLoading(a.id), usage: snapshot
      }
    }), run)
  const syncContext = () => {
    void commands.executeCommand('setContext', 'agentAccounts.hasAccounts', !!store.list().length)
    void commands.executeCommand('setContext', 'agentAccounts.ownTerminalFocused',
      !!window.activeTerminal && !!manager.owner(window.activeTerminal))
  }
  syncContext()
  const focus = () => commands.executeCommand('agentAccounts.sidebar.focus')
  context.subscriptions.push(
    usage, manager, { dispose: () => {
      lifetime.abort()
      for (const request of identities.values()) request.controller.abort()
    } },
    usage.onDidChange(() => sidebar.update()),
    store.onDidChange(() => sidebar.update()),
    manager.onDidChange(() => sidebar.update()),
    store.onDidChange(() => { usage.schedule(); syncContext() }),
    window.onDidChangeActiveTerminal(t => { manager.activeChanged(t); syncContext() }),
    manager.onDidChange(syncContext),
    window.onDidChangeWindowState(event => usage.setFocused(event.focused)),
    workspace.onDidChangeConfiguration(event => {
      if (event.affectsConfiguration('agentAccounts')) usage.schedule()
    }),
    window.registerWebviewViewProvider('agentAccounts.sidebar', sidebar),
    commands.registerCommand('agentAccounts.sort', focus),
    ...(['addAccount', 'openTerminal', 'refresh', 'remove'] as const).map(action =>
      commands.registerCommand('agentAccounts.' + action, (id?: unknown) =>
        run(action, typeof id === 'string' ? id : undefined)))
  )

  if (context.extensionMode === vscode.ExtensionMode.Test) return {
    openTest: (name: string, script: string) =>
      manager.create('test', name, { AGENT_ACCOUNTS_TEST: null }, ['node', script])
  }
  if (context.extensionMode !== vscode.ExtensionMode.Development) return
  await commands.executeCommand('setContext', 'agentAccounts.development', true)
  context.subscriptions.push(commands.registerCommand('agentAccounts.openTestTerminal', async () => {
    const terminals = manager.terminals('dev')
    const create = l10n.t('Mở terminal mới')
    const choice = terminals.length ? await window.showQuickPick([create, ...terminals.map(t => t.name)]) : create
    if (!choice) return
    const existing = terminals.find(t => t.name === choice)
    if (existing) return existing.show()
    // F5 đặt biến ở Extension Host. Chỉ in kết quả kiểm tra, không in giá trị.
    await manager.create('dev', 'Agent Test ' + Date.now(), { AGENT_ACCOUNTS_TEST: null },
      ['node', '-e', "console.log('AGENT_ACCOUNTS_TEST' in process.env ? 'FAIL' : 'PASS')"])
  }))
}
