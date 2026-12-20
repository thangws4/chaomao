import { runTests, downloadAndUnzipVSCode } from '@vscode/test-electron'
import { resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'

export async function host(version, suite, prepare) {
  const home = await mkdtemp(resolve(tmpdir(), 'agent-host-'))
  const dir = (...args) => resolve(home, ...args)
  const original = process.env
  try {
    const bin = dir('bin')
    await mkdir(bin)
    await symlink(process.execPath, dir('bin/node'))
    for (const cli of ['claude', 'codex', 'agy']) {
      await writeFile(dir('bin', cli), `#!/bin/sh
if [ "$1" = "--version" ]; then echo "1.0.0"; exit 0; fi
if [ "$#" -ne 0 ]; then exit 1; fi
printf '\\033[36;1m  >_  ${cli}  \\033[0m  ·  Demo\\n\\n'
printf '  CLI mô phỏng  /  Không kết nối mạng\\n\\n'
printf '  Sẵn sàng. Nhập yêu cầu của bạn.\\n\\n  › '
read -r input
`, { mode: 0o700 })
    }
    process.env = {
      HOME: home, USERPROFILE: home, SHELL: '/bin/bash', PATH: bin + ':/usr/bin:/bin',
      LANG: 'C.UTF-8', DISPLAY: original.DISPLAY, XAUTHORITY: original.XAUTHORITY,
      DBUS_SESSION_BUS_ADDRESS: 'unix:path=' + dir('no-bus'), AGENT_ACCOUNTS_TEST: 'present',
      VSCODE_SKIP_GETTING_SHELL_ENV: '1', NODE_EXECUTABLE: process.execPath
    }
    const data = dir('data')
    await mkdir(dir('data/User'), { recursive: true })
    await writeFile(dir('data/User/settings.json'), JSON.stringify({
      'workbench.startupEditor': 'none', 'workbench.colorTheme': 'Default Dark+',
      'window.dialogStyle': 'custom', 'window.titleBarStyle': 'custom',
      'telemetry.telemetryLevel': 'off', 'update.mode': 'none', 'editor.minimap.enabled': false,
      'terminal.integrated.profiles.linux': { Test: { path: '/bin/bash', args: ['--noprofile', '--norc'] } },
      'terminal.integrated.defaultProfile.linux': 'Test', 'terminal.integrated.env.linux': { PATH: process.env.PATH, PS1: '$ ' },
      'agentAccounts.claude.usagePolling': false, 'agentAccounts.codex.usagePolling': false,
      'agentAccounts.antigravity.usagePolling': false
    }))
    const executable = await downloadAndUnzipVSCode({ version })
    const launchArgs = ['--user-data-dir', data, '--extensions-dir', dir('extensions'), '--disable-gpu',
      '--password-store=basic', '--remote-debugging-port=0', '--disable-telemetry']
    const development = await prepare(dir, executable, launchArgs)
    await runTests({
      vscodeExecutablePath: executable, extensionDevelopmentPath: development,
      extensionTestsPath: resolve('test/integration', suite), launchArgs
    })
  } finally {
    process.env = original
    await rm(home, { recursive: true, force: true, maxRetries: 4 })
  }
}
