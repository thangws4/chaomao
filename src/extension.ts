import * as vscode from 'vscode'
import { AccountStore } from './core/accountStore'
import { inheritedOverrides } from './core/env'
import { Log } from './core/log'
import { homeRoot } from './core/paths'
import { TerminalManager } from './core/terminalManager'
import { UsageService } from './core/usageService'
import { providers } from './providers'
import { SidebarProvider } from './ui/sidebarProvider'

const { commands, window, workspace, l10n } = vscode
const settings = () => workspace.getConfiguration('agentAccounts')

export async function activate(context: vscode.ExtensionContext) {
  const log = new Log(window.createOutputChannel('Agent Accounts'))
  context.subscriptions.push(log)
  let store: AccountStore
  let usage: UsageService
  let failure = l10n.t('homeRoot không hợp lệ. Chọn thư mục tuyệt đối rồi tải lại cửa sổ.')
  try {
    const root = homeRoot(settings().get<string>('homeRoot'))
    failure = l10n.t('Kho tài khoản bị hỏng hoặc phiên bản chưa hỗ trợ. Kiểm tra phiên bản extension. Đã khóa ghi.')
    store = await AccountStore.open(context.globalState, root)
    if (store.quarantined) void window.showWarningMessage(l10n.t('Đã cách ly {0} tài khoản hỏng.', store.quarantined))
    failure = l10n.t('Không thể khởi tạo dịch vụ hạn mức. Hãy tải lại cửa sổ.')
    usage = new UsageService({
      state: context.globalState, focused: window.state.focused,
      accounts: () => store.list(),
      enabled: a => providers.has(a.provider) && settings().get(a.provider + '.usagePolling', true),
      intervalMinutes: () => settings().get('usage.refreshIntervalMinutes', 10),
      fetch: async (a, signal) => providers.get(a.provider)?.fetchUsage(a, signal) ?? {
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
    for (const name of ['openTerminal', 'refresh', 'addAccount', 'sort']) {
      context.subscriptions.push(commands.registerCommand('agentAccounts.' + name, report))
    }
    void report()
    return
  }
  const lifetime = new AbortController()
  const loginEnded = async (id: string) => {
    const account = store.get(id)
    const adapter = account && providers.get(account.provider)
    if (!account || !adapter) return
    try {
      const identity = await adapter.readIdentity(account, lifetime.signal)
      if (!lifetime.signal.aborted && store.get(id)) await store.update(id, { identity: identity ?? undefined })
    } catch { log.write('Không đọc được thông tin sau đăng nhập') }
    if (!lifetime.signal.aborted) await usage.refresh(id)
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
  }, id => { if (store.get(id)) usage.terminalClosed(id) }, loginEnded)

  const syncContext = () => {
    void commands.executeCommand('setContext', 'agentAccounts.hasAccounts', !!store.list().length)
    void commands.executeCommand('setContext', 'agentAccounts.ownTerminalFocused',
      !!window.activeTerminal && !!manager.owner(window.activeTerminal))
  }
  syncContext()
  const focus = () => commands.executeCommand('agentAccounts.sidebar.focus')
  context.subscriptions.push(
    usage, manager, { dispose: () => lifetime.abort() },
    store.onDidChange(() => { usage.schedule(); syncContext() }),
    window.onDidChangeActiveTerminal(syncContext),
    manager.onDidChange(syncContext),
    window.onDidChangeWindowState(event => usage.setFocused(event.focused)),
    workspace.onDidChangeConfiguration(event => {
      if (event.affectsConfiguration('agentAccounts')) usage.schedule()
    }),
    window.registerWebviewViewProvider('agentAccounts.sidebar',
      new SidebarProvider(context.extensionUri, inheritedOverrides(process.env))),
    commands.registerCommand('agentAccounts.addAccount', focus),
    commands.registerCommand('agentAccounts.sort', focus),
    commands.registerCommand('agentAccounts.refresh', () => usage.refresh()),
    commands.registerCommand('agentAccounts.openTerminal', async () => {
      const choices = store.list().filter(a => providers.has(a.provider))
      if (!choices.length) return focus()
      const selected = await window.showQuickPick(choices)
      if (selected) await manager.open(selected, providers.get(selected.provider)!)
    })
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
