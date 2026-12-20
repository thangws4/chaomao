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
  const store = await AccountStore.open(context.globalState, homeRoot(settings().get<string>('homeRoot')))
  const usage = new UsageService({
    state: context.globalState, focused: window.state.focused,
    accounts: () => store.list(),
    enabled: a => providers.has(a.provider) && settings().get(a.provider + '.usagePolling', true),
    intervalMinutes: () => settings().get('usage.refreshIntervalMinutes', 10),
    fetch: (a, signal) => providers.get(a.provider)!.fetchUsage(a, signal),
    onCacheError: () => log.write('Không lưu được hạn mức')
  })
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
    onClose: listener => window.onDidCloseTerminal(listener)
  }, id => { if (store.get(id)) usage.terminalClosed(id) })

  const focus = () => commands.executeCommand('agentAccounts.sidebar.focus')
  context.subscriptions.push(
    log, usage, manager,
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
    manager.create('dev', 'Agent Test ' + Date.now(), { AGENT_ACCOUNTS_TEST: null },
      ['node', '-e', "console.log('AGENT_ACCOUNTS_TEST' in process.env ? 'FAIL' : 'PASS')"])
  }))
}
