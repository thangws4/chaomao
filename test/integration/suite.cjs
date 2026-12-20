const vscode = require('vscode')
exports.run = async () => {
  await vscode.extensions.getExtension('agent-accounts.agent-accounts').activate()
  await vscode.commands.executeCommand('agentAccounts.openTerminal')
}
