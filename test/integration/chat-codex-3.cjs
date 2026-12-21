const fs = require('node:fs')
const { join } = require('node:path')

exports.run = async ({ command, vscode, until }) => {
  const cli = join(process.env.HOME, 'bin/codex')
  try {
    await command('agentAccounts.chat.resume')
    await until(() => fs.existsSync(join(process.env.HOME, 'c3-resumed')), 'Không resume đúng CLI cô lập sau khi đóng adapter')
  } finally {
    for (const terminal of vscode.window.terminals) if (terminal.name === 'Codex · Demo') terminal.dispose()
    await vscode.workspace.getConfiguration('agentAccounts').update('codex.useDaemon', undefined, true)
    fs.renameSync(cli + '.original', cli)
  }
}
