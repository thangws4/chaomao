const vscode = require('vscode')
const { execFileSync } = require('node:child_process')
const { setTimeout: wait } = require('node:timers/promises')
const { join } = require('node:path')
const assert = require('node:assert/strict')

exports.run = async () => {
  assert.ok(execFileSync('xwininfo', ['-root', '-tree'], { encoding: 'utf8' }).includes('Code'))
  execFileSync('xdotool', ['getwindowfocus', 'windowsize', '1560', '900'])
  const api = await vscode.extensions.getExtension(process.env.TEST_EXTENSION_ID).activate()
  const command = vscode.commands.executeCommand
  const doc = await vscode.workspace.openTextDocument({ language: 'markdown', content:
    '# Agent Accounts\n\n## Làm việc với Agent Terminal\n\n' +
    '1. Chọn tài khoản ở thanh bên.\n2. Dùng Shift + Enter để mở thêm phiên.\n' +
    '3. Nhấn Ctrl + PageDown để đổi tab.\n\n## Phím tắt\n\n' +
    '- Alt + K   Gửi vùng chọn\n- Ctrl + F  Tìm trong terminal\n- F6        Chuyển đến thanh tab\n' })
  await vscode.window.showTextDocument(doc, vscode.ViewColumn.One)
  await command('agentAccounts.sidebar.focus')
  await wait(800)
  for (const id of api.demo) await command('agentAccounts.openTerminal', id)
  await wait(1400)
  for (const [name, file] of [['Default Dark+', 'dark'], ['Default Light+', 'light'], ['Default High Contrast', 'contrast']]) {
    await vscode.workspace.getConfiguration('workbench').update('colorTheme', name, vscode.ConfigurationTarget.Global)
    await command('notifications.clearAll')
    await wait(800)
    const output = join(__dirname, '../../docs/reviews/terminal-t3', file + '.png')
    console.log(execFileSync(process.env.NODE_EXECUTABLE,
      [join(__dirname, 'terminalCapture.mjs'), file, output], { encoding: 'utf8', timeout: 20000 }).trim())
  }
  await command('workbench.action.closeActiveEditor')
  await wait(1600)
}
