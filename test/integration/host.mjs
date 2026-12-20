import { runTests, downloadAndUnzipVSCode } from '@vscode/test-electron'
import { resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { copyFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'

export async function host(version, suite, prepare) {
  const manifest = JSON.parse(await readFile('package.json', 'utf8'))
  const home = await mkdtemp(resolve(tmpdir(), 'agent-host-'))
  const dir = (...args) => resolve(home, ...args)
  const original = process.env
  try {
    const bin = dir('bin')
    await mkdir(bin)
    await symlink(process.execPath, dir('bin/node'))
    if (suite === 'suite.cjs') await writeFile(dir('version-failure'), '')
    for (const cli of ['claude', 'codex', 'agy']) {
      await writeFile(dir('bin', cli), `#!/bin/sh
if [ "$1" = "--version" ] && [ "${cli}" = codex ] && [ -f "$HOME/version-failure" ]; then
  unlink "$HOME/version-failure"
  exit 1
fi
if [ "$1" = "--version" ]; then echo "1.0.0"; exit 0; fi
if [ "$1" = login ] && [ "${cli}" = codex ]; then
  case "$CODEX_HOME" in
    "$HOME"/.agent-accounts/codex/*) touch "$CODEX_HOME/demo-ready"; exit 0 ;;
    *) exit 1 ;;
  esac
fi
if [ "$1" = "app-server" ]; then
  read -r input
  echo '{"id":1,"result":{"userAgent":"test"}}'
  read -r input
  read -r input
  if [ -n "$CODEX_HOME" ] && [ -f "$CODEX_HOME/demo-ready" ]; then
    echo '{"id":2,"result":{"account":{"type":"chatgpt","planType":"team"}}}'
    read -r input
    echo '{"id":3,"result":{"rateLimits":{"primary":{"usedPercent":38,"windowDurationMins":300},"secondary":{"usedPercent":71,"windowDurationMins":10080}}}}'
    exit 0
  fi
  echo '{"id":2,"result":{"account":null}}'
  exit 0
fi
if [ "$#" -ne 0 ]; then exit 1; fi
if [ "\${CODEX_HOME+x}\${CLAUDE_CONFIG_DIR+x}" = "" ]; then echo PASS >> "$HOME/launch"; fi
printf '\\033[36;1m  >_  ${cli}  \\033[0m  ·  Demo\\n\\n'
printf '  CLI mô phỏng  /  Không kết nối mạng\\n\\n'
printf '  Sẵn sàng. Nhập yêu cầu của bạn.\\n\\n  › '
read -r input
`, { mode: 0o700 })
    }
    process.env = {
      HOME: home, USERPROFILE: home, SHELL: '/bin/bash', PATH: bin + ':/usr/bin:/bin',
      LANG: 'C.UTF-8', DISPLAY: original.DISPLAY, XAUTHORITY: original.XAUTHORITY,
      DBUS_SESSION_BUS_ADDRESS: 'unix:path=' + dir('no-bus'),
      VSCODE_SKIP_GETTING_SHELL_ENV: '1', NODE_EXECUTABLE: process.execPath,
      TEST_EXTENSION_ID: manifest.publisher + '.' + manifest.name
    }
    if (suite === 'suite.cjs') {
      process.env.CODEX_HOME = dir('inherited')
      process.env.CLAUDE_CONFIG_DIR = dir('inherited')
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
    const launchArgs = ['--ozone-platform=x11', '--user-data-dir', data, '--extensions-dir', dir('extensions'), '--disable-gpu',
      '--password-store=basic', '--remote-debugging-port=0', '--disable-telemetry']
    const development = await prepare(dir, executable)
    if (suite === 'suite.cjs') {
      await mkdir(dir('driver'))
      await writeFile(dir('driver/package.json'), JSON.stringify({
        name: 'account-test-driver', publisher: 'local', version: '1.0.0', engines: { vscode: '^1.95.0' },
        activationEvents: ['onStartupFinished'], main: './driver.cjs'
      }))
      await copyFile('test/integration/driver.cjs', dir('driver/driver.cjs'))
      process.env.TEST_SUITE = resolve('test/integration', suite)
      const paths = [dir('driver'), ...[development].flat()]
      const child = spawn(executable, [...launchArgs, '--no-sandbox', '--disable-updates', '--skip-welcome',
        '--skip-release-notes', '--disable-workspace-trust', ...paths.map(p => '--extensionDevelopmentPath=' + p)],
      { stdio: 'ignore', detached: true, env: { ...process.env } })
      const timer = setTimeout(() => { if (child.pid) process.kill(-child.pid, 'SIGKILL') }, 90000)
      try {
        await once(child, 'close')
        const result = await readFile(dir('result'), 'utf8').catch(() => 'Không có kết quả từ Extension Host')
        if (!result.startsWith('PASS ')) throw new Error(result)
        console.log(result + (process.env.INSTALLED_TEST ? ' VSIX' : ' source') +
          ' · activate · add · CLI recovery · openTerminal · reuse · Shift · env · remove · simulated login · quota')
      } finally { clearTimeout(timer) }
      return
    }
    await runTests({
      vscodeExecutablePath: executable, extensionDevelopmentPath: development,
      extensionTestsPath: resolve('test/integration', suite), launchArgs
    })
  } finally {
    process.env = original
    await rm(home, { recursive: true, force: true, maxRetries: 4 })
  }
}
