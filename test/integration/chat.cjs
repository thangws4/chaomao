const vscode = require('vscode')
const assert = require('node:assert/strict')
const path = require('node:path')
const { setTimeout: wait } = require('node:timers/promises')

exports.afterReload = async ({ until, interact }) => {
  await until(() => vscode.window.tabGroups.all.some(group => group.tabs.some(t => t.label === 'Agent Chat')))
  await wait(1500)
  await interact('serialized')
}

exports.run = async ({ choose, right, until, interact }) => {
  await choose('addAccount', 'agy')
  await interact('name-chat')
  const panel = () => right()?.tabs.find(t => t.input instanceof vscode.TabInputWebview && t.label === 'Agent Chat')
  await until(panel)
  await interact('chat')
  await until(() => vscode.window.activeTextEditor?.document.uri.fsPath === path.join(process.env.HOME, 'work/sample.txt') &&
    vscode.window.activeTextEditor.selection.active.line === 1, 'Sai liên kết tệp và dòng')
  const config = vscode.workspace.getConfiguration('agentAccounts')
  await config.update('defaultOpenMode', 'terminal', vscode.ConfigurationTarget.Global)
  await interact('button-chat')
  await config.update('defaultOpenMode', undefined, vscode.ConfigurationTarget.Global)
  await interact('tabs')
  assert.equal(vscode.window.tabGroups.all.flatMap(g => g.tabs).filter(t => t.label === 'Agent Chat').length, 1)
}
