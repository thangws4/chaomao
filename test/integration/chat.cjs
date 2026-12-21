const vscode = require('vscode')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const agents = () => fs.readFileSync(path.join(process.env.HOME, 'agents'), 'utf8').trim().split('\n')
  .map(Number).filter(pid => fs.existsSync('/proc/' + pid))

exports.afterReload = async ({ until, interact, choose }) => {
  await until(() => agents().length === 2, 'Không khôi phục đúng hai phiên')
  await interact('restored')
  await choose('remove', 'remove-chat')
  await until(() => !agents().length, 'Xóa tài khoản chưa dừng agent')
  await interact('removed')
}

exports.run = async ({ choose, command, until, interact }) => {
  await choose('addAccount', 'agy')
  await interact('name-chat')
  await interact('chat')
  await until(() => vscode.window.activeTextEditor?.document.uri.fsPath === path.join(process.env.HOME, 'work/sample.txt') &&
    vscode.window.activeTextEditor.selection.active.line === 1, 'Sai liên kết tệp và dòng')
  const before = agents()
  assert.equal(before.length, 1)
  await command('workbench.action.toggleAuxiliaryBar')
  await interact('hidden')
  await command('agentAccounts.chatView.focus')
  await interact('visible')
  assert.deepEqual(agents(), before)
  const config = vscode.workspace.getConfiguration('agentAccounts')
  await config.update('defaultOpenMode', 'terminal', vscode.ConfigurationTarget.Global)
  await interact('button-chat')
  await config.update('defaultOpenMode', undefined, vscode.ConfigurationTarget.Global)
  await interact('tabs')
  assert.equal(vscode.window.tabGroups.all.flatMap(g => g.tabs).filter(t => t.label === 'Agent Chat').length, 0)
}
