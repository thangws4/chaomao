import { checkProcesses } from './processes.mjs'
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
  const gpu = suite === 'terminalVisual.cjs' && original.WEBGL === '1'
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
  else
    echo '{"id":2,"result":{"account":null}}'
  fi
  # Like a real server, stay connected until the client finishes reading.
  # Exiting immediately can race the stdout event in the extension host.
  read -r input
  exit 0
fi
if [ -n "$AGENT_ACCOUNTS_PTY" ]; then
  test "$PWD" = "$HOME" && test "$TERM" = xterm-256color && test "$COLORTERM" = truecolor || exit 2
  test -z "$ELECTRON_RUN_AS_NODE$VSCODE_PID$CLAUDE_CONFIG_DIR" || exit 3
  if [ "$1" = "--no-daemon" ] && [ -f "$CODEX_HOME/demo-ready" ]; then
    echo isolated > "$HOME/panel-ready"
  elif [ "$#" = 0 ] && [ -z "$CODEX_HOME" ]; then
    echo default > "$HOME/panel-ready"
  else exit 4; fi
  echo "$PPID" > "$HOME/shell-pid"
  stty -echo
  if [ -n "$CODEX_HOME" ]; then
    stty -isig
    trap 'stty isig echo; echo INTERRUPTED; exit 130' INT
    if [ -f "$HOME/ignore-interrupt" ]; then trap "" INT; fi
    if [ -f "$HOME/default-interrupt" ]; then trap - INT; stty isig echo; echo PANEL_READY isolated; exec sleep 90; fi
  fi
  echo PANEL_READY "$(cat "$HOME/panel-ready")" "$PPID"
  if [ ! -f "$HOME/clipboard-done" ] && [ -z "$CODEX_HOME" ]; then
    printf '\\033[32mNEEDLE\\033[0m\\r\\nsample.txt:3:4\\r\\n\\033[?2004h'
    stty -icanon -icrnl min 1
    pasted=$(dd bs=1 count=15 2>/dev/null)
    if [ "$pasted" = "$(printf '\\033[200~x\\ry\\033[201~')" ]; then echo PASTE_OK; fi
    primary=$(dd bs=1 count=15 2>/dev/null)
    if [ "$primary" = "$(printf '\\033[200~a\\rb\\033[201~')" ]; then echo PRIMARY_OK; fi
    printf '\\033[?2004l'
    selected=$(dd bs=1 count=14 2>/dev/null)
    if [ "$selected" = "sample.txt:2-3" ]; then echo SELECTION_OK; fi
    stty -isig
    control=$(dd bs=1 count=1 2>/dev/null)
    if [ "$control" = "$(printf '\\003')" ]; then echo CTRL_C_OK; fi
    expected="'$HOME/drop file'"
    dropped=$(dd bs=1 count=\${#expected} 2>/dev/null)
    if [ "$dropped" = "$expected" ]; then echo DROP_OK; fi
    stty icanon icrnl isig
    touch "$HOME/clipboard-done"
  fi
  for i in 0 1 2; do
    read -r input
    if [ "$input" = a ]; then echo "INPUT_ONCE_$i"; else echo BAD_INPUT; fi
  done
  stty echo
  sleep 90 &
  echo $! > "$HOME/job-pid"
  setsid -f /bin/sh -c 'echo $$ > "$HOME/detached-pid"; exec sleep 90' </dev/null >/dev/null 2>&1
  setsid -f /bin/sh -c 'trap "" HUP TERM; sleep 90 & echo $! > "$HOME/double-pid"; exit' </dev/null >/dev/null 2>&1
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
      HOME: home, HISTFILE: dir('history'), HISTCONTROL: 'ignoreboth', USERPROFILE: home, SHELL: '/bin/bash', PATH: bin + ':/usr/bin:/bin',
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
    if (suite === 'suite.cjs') await writeFile(dir('data/User/keybindings.json'), JSON.stringify([
      { key: 'ctrl+shift+j', command: 'accountTest.passthrough' }
    ]))
    await writeFile(dir('data/User/settings.json'), JSON.stringify({
      'agentAccounts.terminal.renderer': 'dom',
      ...(suite === 'bench.cjs' ? { 'agentAccounts.terminal.scrollback': 10000 } : {}),
      ...(suite === 'terminalVisual.cjs' ? {
        'agentAccounts.terminal.renderer': gpu ? 'auto' : 'dom', 'agentAccounts.terminal.confirmClose': false,
        'editor.fontFamily': 'Noto Sans Mono', 'terminal.integrated.fontFamily': 'Noto Sans Mono', 'terminal.integrated.fontSize': 15,
        'terminal.integrated.lineHeight': 1.15
      } : {}),
      ...(suite === 'visual.cjs' ? { 'agentAccounts.terminal.location': 'native' } : {}),
      'workbench.startupEditor': 'none', 'workbench.colorTheme': 'Default Dark+',
      'window.dialogStyle': 'custom', 'window.titleBarStyle': 'custom',
      'telemetry.telemetryLevel': 'off', 'update.mode': 'none', 'editor.minimap.enabled': false,
      'terminal.integrated.profiles.linux': { Test: { path: '/bin/bash', args: ['--noprofile', '--norc'] } },
      'terminal.integrated.defaultProfile.linux': 'Test', 'terminal.integrated.env.linux': { PATH: process.env.PATH, PS1: '$ ' },
      'agentAccounts.claude.usagePolling': false, 'agentAccounts.codex.usagePolling': false,
      'agentAccounts.antigravity.usagePolling': false
    }))
    const executable = await downloadAndUnzipVSCode({ version })
    const launchArgs = ['--ozone-platform=x11', '--user-data-dir', data, '--extensions-dir', dir('extensions'),
      '--password-store=basic', '--remote-debugging-port=0', '--disable-telemetry']
    if (suite === 'bench.cjs') launchArgs.push('--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows')
    else if (!gpu) launchArgs.push('--disable-gpu')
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
      const timer = setTimeout(() => { if (child.pid) process.kill(-child.pid, 'SIGKILL') }, 150000)
      try {
        await once(child, 'close')
        const result = await readFile(dir('result'), 'utf8').catch(() => 'Không có kết quả từ Extension Host')
        if (!result.startsWith('PASS ')) throw new Error(result)
        console.log(result + (process.env.INSTALLED_TEST ? ' VSIX' : ' source') +
          ' · activate · add · CLI recovery · openTerminal · reuse · Shift · panel tabs · reload · switch · Ctrl+P · Ctrl+Shift+J · Ctrl+Esc · search · clipboard · theme · link · Alt+K · Ctrl+C · drop · echo · stty · cleanup · env · remove · simulated login · quota')
      } finally { clearTimeout(timer) }
      return
    }
    await runTests({
      vscodeExecutablePath: executable, extensionDevelopmentPath: development,
      extensionTestsPath: suite === 'bench.cjs' ? dir(suite) : resolve('test/integration', suite), launchArgs
    })
  } finally {
    process.env = original
    try { await checkProcesses(home) }
    finally { await rm(home, { recursive: true, force: true, maxRetries: 4 }) }
  }
}
