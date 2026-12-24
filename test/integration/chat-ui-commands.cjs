const { setTimeout: wait } = require('node:timers/promises')
const { palette } = require('./action-menu.cjs')

exports.run = async ({ vscode, interact, command }) => {
  if (!process.env.READER_CAPTURE) return
  const settings = vscode.workspace.getConfiguration('workbench')
  const motion = settings.inspect('reduceMotion')?.globalValue
  const original = settings.get('colorTheme')
  const colors = settings.get('colorCustomizations')
  try {
    for (const [theme, file] of [['Default Dark Modern', 'dark'], ['Default Light Modern', 'light'],
      ['Default High Contrast', 'contrast'], ['Default Light Modern', 'custom']]) {
      // One theme per run, for a computer that is too busy for all of them within the time limit.
      if (process.env.READER_ONLY && process.env.READER_ONLY !== file) continue
      process.env.READER_THEME = file
      await settings.update('colorTheme', theme, vscode.ConfigurationTarget.Global)
      if (file === 'custom') await settings.update('reduceMotion', 'on', vscode.ConfigurationTarget.Global)
      await settings.update('colorCustomizations', file === 'custom' ? {
        ...colors, ...palette,
        'progressBar.background': '#008060',
        'badge.background': '#00474a',
        'badge.foreground': '#f5ffff',
        'quickInput.background': '#e7f0f7',
        'quickInput.foreground': '#203951',
        'quickInputList.focusBackground': '#c7dfee',
        'quickInputList.focusForeground': '#112c48'
      } : colors, vscode.ConfigurationTarget.Global)
      await wait(600)
      await command('notifications.clearAll')
      await interact('chat-ui-commands.mjs')
      const { ganttSource } = await import('../fakes/scenarios/ui/conversation.mjs')
      require('node:assert/strict').equal(await vscode.env.clipboard.readText(), ganttSource)
    }
  } finally {
    delete process.env.READER_THEME
    await settings.update('reduceMotion', motion, vscode.ConfigurationTarget.Global)
    await settings.update('colorCustomizations', colors, vscode.ConfigurationTarget.Global)
    await settings.update('colorTheme', original, vscode.ConfigurationTarget.Global)
  }
}
