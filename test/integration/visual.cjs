const vscode = require('vscode')
const assert = require('node:assert/strict')
const { execFile } = require('node:child_process')
const { promisify } = require('node:util')
const { setTimeout: wait } = require('node:timers/promises')
const path = require('node:path')

exports.run = async () => {
  const extension = vscode.extensions.getExtension('agent-accounts.agent-accounts')
  const api = await extension.activate()
  const command = vscode.commands.executeCommand
  const doc = await vscode.workspace.openTextDocument({ language: 'markdown', content:
    '# Agent Accounts\n\n## Phiên làm việc\n\n- Chọn tài khoản ở thanh bên trái.\n- Nhấn Shift + Enter để mở tab mới.\n- Dùng Alt + ↑ hoặc ↓ để sắp xếp.\n\nDữ liệu minh họa · CLI mô phỏng\n' })
  await vscode.window.showTextDocument(doc, vscode.ViewColumn.One)
  await command('agentAccounts.sidebar.focus')
  await wait(400)
  for (let i = 0; i < 3; i++) await command('workbench.action.increaseViewSize')
  await command('agentAccounts.openTerminal', api.first)
  assert.ok(vscode.window.terminals.some(t => t.name === 'Claude · Công việc'))
  await wait(900)
  for (const [theme, file] of [['Default Dark+', 'dark'], ['Default Light+', 'light'], ['Default High Contrast', 'contrast']]) {
    await vscode.workspace.getConfiguration('workbench').update('colorTheme', theme, vscode.ConfigurationTarget.Global)
    await wait(800)
    await command('notifications.clearAll')
    const output = path.resolve(__dirname, '../../docs/reviews/phase-6', file + '.png')
    const { stdout } = await promisify(execFile)(process.env.NODE_EXECUTABLE,
      [path.join(__dirname, 'devtools.mjs'), file, output], { timeout: 20000 })
    console.log(stdout.trim())
  }
  await wait(500)
  assert.equal(api.order()[0], 'Cá nhân')
}
