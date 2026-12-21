const assert = require('node:assert/strict')
const { setTimeout: wait } = require('node:timers/promises')

exports.run = async ({ vscode, until, interact, command }) => {
  const expected = 'const html = "<b>&";\n'
  assert.equal(await vscode.env.clipboard.readText(), expected)
  const doc = vscode.workspace.textDocuments.find(d => d.fileName.endsWith('/sample.txt'))
  await until(() => doc?.getText().includes(expected), 'Không chèn mã vào trình soạn thảo')
  if (!process.env.CHAT_UI_CAPTURE) return
  const settings = vscode.workspace.getConfiguration('workbench')
  const original = settings.get('colorTheme')
  try {
    for (const [theme, file] of [['Default Dark Modern', 'dark'], ['Default Light Modern', 'light'], ['Default High Contrast', 'contrast']]) {
      process.env.CHAT_UI_THEME = file
      await settings.update('colorTheme', theme, vscode.ConfigurationTarget.Global)
      await wait(600)
      await command('notifications.clearAll')
      await interact('chat-ui-views.mjs')
    }
  } finally {
    delete process.env.CHAT_UI_THEME
    await settings.update('colorTheme', original, vscode.ConfigurationTarget.Global)
  }
}
