const vscode = require('vscode')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { setTimeout: wait } = require('node:timers/promises')
const { execFile } = require('node:child_process')
const { promisify } = require('node:util')

async function until(read, message = 'Thiếu terminal ở cột hai hoặc biến kế thừa chưa được gỡ') {
  for (let i = 0; i < 150; i++) {
    if (read()) return
    await wait(100)
  }
  assert.fail(message)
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
    assert.equal(extension.packageJSON.version, process.env.INSTALLED_TEST)
    const files = fs.readdirSync(extension.extensionPath, { recursive: true })
    assert.deepEqual(files.filter(file => /^(docs|test|node_modules)(\/|$)|bench|harness|fixture|\.map$/i.test(file)), [])
    const guide = fs.readFileSync(path.join(extension.extensionPath, 'readme.md'), 'utf8')
    assert.match(guide, /Agent Chat/)
    for (const name of ['claude', 'codex']) assert.ok(files.includes('dist/agents/' + name + '.mjs'))
    assert.doesNotMatch(guide, /docs\/reviews\//)
    assert.ok(extension.extensionPath.startsWith(path.join(process.env.HOME, 'extensions') + path.sep))
  }
  await extension.activate()
  assert.ok(extension.isActive)
  const reload = path.join(process.env.HOME, 'reload-window')
  if (fs.existsSync(reload)) {
    await until(() => vscode.window.tabGroups.all.some(group => group.tabs.some(t => t.label === 'Agent Chat')))
    await wait(1500)
    await interact('serialized')
    return
  }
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
  await interact('play')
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
  await choose('addAccount', 'agy')
  await choose('openChat', 'pick-chat')
  const panel = () => right()?.tabs.find(t => t.input instanceof vscode.TabInputWebview && t.label === 'Agent Chat')
  await until(panel)
  await interact('chat')
  await until(() => vscode.window.activeTextEditor?.document.uri.fsPath === path.join(process.env.HOME, 'work/sample.txt') &&
    vscode.window.activeTextEditor.selection.active.line === 1, 'Sai liên kết tệp và dòng')
  await choose('openChat', 'pick-chat')
  await interact('tabs')
  assert.equal(vscode.window.tabGroups.all.flatMap(g => g.tabs).filter(t => t.label === 'Agent Chat').length, 1)
  fs.writeFileSync(reload, '')
  // The driver is activated again in the next extension host.
  void command('workbench.action.reloadWindow')
  await new Promise((_, reject) => setTimeout(() => reject(new Error('Reload timeout')), 20000))
}
