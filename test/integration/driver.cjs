// --extensionTestsPath khiến DialogService từ chối modal. Driver này chỉ được
// nạp trong cửa sổ tạm và điều khiển giao diện qua các lệnh công khai.
const vscode = require('vscode')
const { writeFileSync } = require('node:fs')
const { join } = require('node:path')

exports.activate = () => {
  void require(process.env.TEST_SUITE).run().then(() => {
    writeFileSync(join(process.env.HOME, 'result'), 'PASS ' + vscode.version)
  }, error => {
    if (process.env.ROUTING_CAPTURE) writeFileSync(join(process.env.ROUTING_CAPTURE, 'error.log'), error.stack)
    const step = error.cmd?.split(' ').at(-1) ?? 'suite'
    const detail = error.stderr?.match(/AssertionError \[ERR_ASSERTION\]: ([^\n]+)/)?.[1] ?? error.stderr?.match(/^\w*Error\b.*/m)?.[0] ?? (error.cmd ? undefined : error.message?.split('\n')[0])
    const location = error.stack?.match(/suite\.cjs:\d+/)?.[0]
    writeFileSync(join(process.env.HOME, 'result'), [step, detail, location, error.code].filter(Boolean).join(' '))
  }).finally(() => vscode.commands.executeCommand('workbench.action.quit'))
}
