const vscode = require('vscode')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { setTimeout: wait } = require('node:timers/promises')
const { execFile } = require('node:child_process')
const { promisify } = require('node:util')

async function until(read) {
  for (let i = 0; i < 150; i++) {
    if (read()) return
    await wait(100)
  }
  assert.fail('Thiếu terminal ở cột hai hoặc biến kế thừa chưa được gỡ')
}
const interact = action => promisify(execFile)(process.env.NODE_EXECUTABLE,
  [path.join(__dirname, 'interact.mjs'), action], { timeout: 16000 })
const command = vscode.commands.executeCommand
async function choose(name, action) {
  await Promise.all([command('agentAccounts.' + name), interact(action)])
}
exports.run = async () => {
  const extension = vscode.extensions.getExtension(process.env.TEST_EXTENSION_ID)
  assert.ok(extension)
  assert.equal(process.env.CODEX_HOME, path.join(process.env.HOME, 'inherited'))
  assert.equal(process.env.CLAUDE_CONFIG_DIR, process.env.CODEX_HOME)
  if (process.env.INSTALLED_TEST) {
    assert.ok(extension.extensionPath.startsWith(path.join(process.env.HOME, 'extensions') + path.sep))
  }
  await extension.activate()
  assert.ok(extension.isActive)
  const doc = await vscode.workspace.openTextDocument({ content: '' })
  await vscode.window.showTextDocument(doc, vscode.ViewColumn.One)
  await command('agentAccounts.sidebar.focus')
  await interact('empty')
  await interact('missing')
  await choose('addAccount', 'add')
  await interact('recovered')
  const marker = path.join(process.env.HOME, 'launch')
  const right = () => vscode.window.tabGroups.all.find(g => g.viewColumn === vscode.ViewColumn.Two)
  const tabs = () => right()?.tabs.filter(t =>
    t.input instanceof vscode.TabInputTerminal && t.label === 'Codex · System default').length
  const passed = n => fs.existsSync(marker) && fs.readFileSync(marker, 'utf8') === 'PASS\n'.repeat(n)
  await choose('openTerminal', 'open')
  await until(() => tabs() === 1 && passed(1))
  await choose('openTerminal', 'open')
  assert.equal(vscode.window.terminals.length, 1)
  await interact('shift')
  await until(() => tabs() === 2 && passed(2))
  await choose('remove', 'remove')
  await until(() => !vscode.window.terminals.length)
  await interact('empty')
  await choose('addAccount', 'isolated')
  const login = vscode.window.terminals.find(t => t.name === 'Codex · Demo')
  assert.ok(login)
  const profiles = path.join(process.env.HOME, '.agent-accounts', 'codex')
  await until(() => fs.readdirSync(profiles).some(dir => fs.existsSync(path.join(profiles, dir, 'demo-ready'))))
  // Khi Bash chạy với --norc, VS Code có thể không gửi sự kiện kết thúc lệnh.
  login.dispose()
  await until(() => !vscode.window.terminals.length)
  assert.ok(vscode.window.state.focused)
  await interact('quota')
}
