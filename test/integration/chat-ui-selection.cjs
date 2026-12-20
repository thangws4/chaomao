const path = require('node:path')

exports.run = async ({ vscode, command }) => {
  const doc = await vscode.workspace.openTextDocument(path.join(process.env.HOME, 'work/sample.txt'))
  const editor = await vscode.window.showTextDocument(doc, vscode.ViewColumn.One)
  editor.selection = new vscode.Selection(1, 0, 1, 6)
  await command('agentAccounts.chat.sendSelection')
}
