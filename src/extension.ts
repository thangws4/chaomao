import * as vscode from 'vscode'
import { SidebarProvider } from './ui/sidebarProvider'

export function activate(context: vscode.ExtensionContext) {
  const { commands, window } = vscode
  context.subscriptions.push(window.registerWebviewViewProvider(
    'agentAccounts.sidebar', new SidebarProvider(context.extensionUri)
  ))
  for (const command of ['openTerminal', 'addAccount', 'refresh', 'sort']) {
    context.subscriptions.push(commands.registerCommand('agentAccounts.' + command,
      () => commands.executeCommand('agentAccounts.sidebar.focus')))
  }

  if (context.extensionMode !== vscode.ExtensionMode.Development) return
  void commands.executeCommand('setContext', 'agentAccounts.development', true)
  const terminals = new Set<vscode.Terminal>()
  context.subscriptions.push(
    window.onDidCloseTerminal(t => terminals.delete(t)),
    commands.registerCommand('agentAccounts.openTestTerminal', async () => {
      const existing = [...terminals]
      const choice = existing.length ? await window.showQuickPick([
        vscode.l10n.t('Mở terminal mới'), ...existing.map(t => t.name)
      ]) : vscode.l10n.t('Mở terminal mới')
      if (!choice) return
      const reuse = existing.find(t => t.name === choice)
      if (reuse) return reuse.show()
      const group = window.tabGroups.all.find(g => g.tabs.some(tab =>
        tab.input instanceof vscode.TabInputTerminal && existing.some(t => t.name === tab.label)))
      const terminal = window.createTerminal({
        name: 'Agent Test ' + Date.now(), isTransient: true, env: { AGENT_ACCOUNTS_TEST: null },
        location: { viewColumn: group?.viewColumn ?? vscode.ViewColumn.Beside, preserveFocus: false }
      })
      terminals.add(terminal)
      terminal.show()
    })
  )
}
