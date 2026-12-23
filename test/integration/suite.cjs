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
  [path.join(__dirname, 'interact.mjs'), action], {
    timeout: process.env.FAKE_ROUTING ? 60000 : action === 'chat-ui-commands.mjs' || process.env.CHAT_UI_THEME ? 60000 : 16000
  })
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
    assert.deepEqual(files.filter(file => /^(docs|test|node_modules)(\/|$)|bench|harness|fixture|fake|reviews|\.map$/i.test(file)), [])
    const guide = fs.readFileSync(path.join(extension.extensionPath, 'readme.md'), 'utf8')
    assert.match(guide, /Agent Chat/)
    for (const name of ['claude', 'codex']) assert.ok(files.includes('dist/agents/' + name + '.mjs'))
    assert.doesNotMatch(fs.readFileSync(path.join(extension.extensionPath, 'dist/agents/claude.mjs'), 'utf8'), /Anthropic PBC/)
    assert.ok(files.includes('dist/webview/diagram.html'), 'Missing bundled Mermaid renderer')
    for (const page of ['chat', 'changes', 'main', 'plan']) for (const type of ['js', 'css']) assert.ok(files.includes(`dist/webview/${page}.${type}`), 'Missing page ' + page)
    for (const font of ['Geist', 'IoskeleyMono']) assert.ok(files.includes('webview/fonts/' + font + '-OFL.txt'))
    assert.doesNotMatch(guide, /docs\/reviews\//)
    assert.deepEqual(files.filter(file => file.endsWith('.png')), ['media/icon.png'])
    const notices = fs.readFileSync(path.join(extension.extensionPath, 'ThirdPartyNotices.txt'), 'utf8')
    for (const name of ['@agentclientprotocol/sdk', 'claude-agent-acp', 'codex-acp',
      'markdown-it', 'highlight.js', 'entities', 'linkify-it', 'mdurl', 'uc.micro', 'punycode.js', '@mermaid-js/tiny']) {
      assert.ok(notices.includes(name), 'Thiếu thông báo giấy phép ' + name)
    }
    assert.ok(extension.extensionPath.startsWith(path.join(process.env.HOME, 'extensions') + path.sep))
  }
  await extension.activate()
  assert.ok(extension.isActive)
  if (process.env.RESTRICTED) {
    assert.equal(vscode.workspace.isTrusted, false)
    await command('agentAccounts.chatView.focus')
    await interact('restricted')
    assert.equal(fs.existsSync(path.join(process.env.HOME, 'cli-called')), false)
    if (process.env.FAKE_ROUTING || process.env.ROUTING_SMOKE) return
    await command('workbench.trust.manage')
    await interact('grant-trust')
    await until(() => vscode.workspace.isTrusted, 'Workspace chưa được tin cậy')
    await command('agentAccounts.chatView.focus')
    await interact('removed')
    return
  }
  if (process.env.EDITOR_SUITE) {
    await command('agentAccounts.openChat', process.env.ROUTING_FIRST)
    await command('notifications.clearAll')
    return require('./editor.cjs').run({ until, command, interact })
  }
  if (process.env.FAKE_ROUTING) {
    const marker = path.join(process.env.HOME, 'reload-routing')
    if (fs.existsSync(marker)) {
      await command('agentAccounts.chatView.focus')
      await interact('routing-reload')
      await command('agentAccounts.openChat', process.env.ROUTING_FIRST)
      await interact('chat-claude-review.mjs')
      return
    }
    await command('agentAccounts.openChat', process.env.ROUTING_FIRST)
    await command('notifications.clearAll')
    await interact('routing')
    await command('agentAccounts.openChat', process.env.ROUTING_FIRST)
    await interact('routing-empty')
    fs.writeFileSync(marker, '')
    void command('workbench.action.reloadWindow')
    await new Promise((_, reject) => setTimeout(() => reject(new Error('Reload timeout')), 20000))
  }
  if (process.env.ROUTING_SMOKE) {
    await command('agentAccounts.sidebar.focus')
    await choose('addAccount', 'agy')
    await choose('openChat', 'pick-chat')
    await interact('chat')
    await until(() => vscode.window.activeTextEditor?.document.uri.fsPath === path.join(process.env.HOME, 'work/sample.txt') &&
      vscode.window.activeTextEditor.selection.active.line === 1, 'Sai liên kết tệp và dòng')
    await command('agentAccounts.sidebar.focus')
    await choose('remove', 'remove')
    await interact('removed')
    return
  }
  if (process.env.READER_CAPTURE) {
    await choose('addAccount', 'agy')
    await choose('openChat', 'pick-chat')
    await require('./chat-ui-commands.cjs').run({ vscode, interact, command })
    await interact('chat-ui-commands.mjs')
    assert.equal(await vscode.env.clipboard.readText(), 'First, read **the timer**.\n\nThen run `pnpm test`.')
    await choose('remove', 'remove-chat')
    return
  }
  const chat = require('./chat.cjs')
  const reload = path.join(process.env.HOME, 'reload-window')
  if (fs.existsSync(reload)) {
    await chat.afterReload({ interact, until, choose })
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
  const mode = value => vscode.workspace.getConfiguration('agentAccounts')
    .update('defaultOpenMode', value, vscode.ConfigurationTarget.Global)
  await command('workbench.action.focusFirstEditorGroup')
  await interact('shortcut-chat')
  await interact('play')
  await until(() => tabs() === 1 && passed(1))
  await mode('terminal')
  await command('workbench.action.focusFirstEditorGroup')
  const terminalActive = () => right()?.activeTab?.input instanceof vscode.TabInputTerminal && right().isActive
  await interact('shortcut-terminal')
  await until(terminalActive, 'Ctrl+Esc không mở terminal')
  await command('workbench.action.focusFirstEditorGroup')
  await interact('name-terminal')
  await until(terminalActive, 'Tên tài khoản không mở terminal')
  await choose('openTerminal', 'open')
  assert.equal(vscode.window.terminals.length, 1)
  await interact('shift')
  await until(() => tabs() === 2 && passed(2))
  await mode(undefined)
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
  const context = { interact, until, command, choose, right, vscode }
  await chat.run(context)
  for (const file of fs.readdirSync(__dirname).sort()) {
    // The review of a Claude chat needs the simulated accounts of routing.mjs, and the chat commands need the paced agent of screenshots.mjs --reader.
    if (!/^chat-(claude|codex|agy|ui)[\w.-]*\.[cm]js$/.test(file) || ['chat-claude-review.mjs', 'chat-ui-commands.mjs'].includes(file)) continue
    if (file.endsWith('.cjs')) await require('./' + file).run(context)
    else await interact(file)
  }
  fs.writeFileSync(reload, '')
  // The driver is activated again in the next extension host.
  void command('workbench.action.reloadWindow')
  await new Promise((_, reject) => setTimeout(() => reject(new Error('Reload timeout')), 20000))
}
