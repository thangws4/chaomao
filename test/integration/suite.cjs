const vscode = require('vscode')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { setTimeout: wait } = require('node:timers/promises')

async function until(read) {
  for (let i = 0; i < 150; i++) {
    const value = read()
    if (value) return value
    await wait(100)
  }
  assert.fail('Không thấy tab terminal hoặc marker sau 15 giây')
}

exports.run = async () => {
  const api = await vscode.extensions.getExtension('agent-accounts.agent-accounts').activate()
  await vscode.commands.executeCommand('agentAccounts.sidebar.focus')
  await vscode.commands.executeCommand('agentAccounts.refresh')
  await vscode.commands.executeCommand('agentAccounts.openTerminal')
  assert.equal(process.env.AGENT_ACCOUNTS_TEST, 'present')
  const doc = await vscode.workspace.openTextDocument({ content: 'Agent Accounts' })
  const terminals = []
  try {
    for (const name of ['Agent One', 'Agent Two']) {
      await vscode.window.showTextDocument(doc, vscode.ViewColumn.One)
      const marker = path.join(process.env.HOME, name)
      const script = marker + '.cjs'
      fs.writeFileSync(script, "require('node:fs').writeFileSync(" + JSON.stringify(marker) +
        ", 'AGENT_ACCOUNTS_TEST' in process.env ? 'FAIL' : 'PASS')")
      terminals.push(await api.openTest(name, script))
      const group = await until(() => vscode.window.tabGroups.all.find(g =>
        g.tabs.some(t => t.input instanceof vscode.TabInputTerminal && t.label === name)))
      assert.equal(group.viewColumn, vscode.ViewColumn.Two)
      await until(() => fs.existsSync(marker) && fs.statSync(marker).size)
      assert.equal(fs.readFileSync(marker, 'utf8'), 'PASS')
    }
    const right = vscode.window.tabGroups.all.find(g => g.viewColumn === vscode.ViewColumn.Two)
    assert.equal(right.tabs.filter(t => t.input instanceof vscode.TabInputTerminal).length, 2)
  } finally {
    for (const terminal of terminals) terminal.dispose()
  }
}
