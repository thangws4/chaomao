import { checkBundles, claudeSdk } from './bundles.mjs'
import { checkProcesses } from './processes.mjs'
import { runTests, downloadAndUnzipVSCode } from '@vscode/test-electron'
import { dirname, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { once } from 'node:events'
import { copyFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { responseImage } from '../fakes/responseImage.mjs'

export const versions = process.env.VSCODE_VERSION ? [process.env.VSCODE_VERSION] : ['1.106.0', 'stable']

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
if [ -n "$RESTRICTED" ]; then touch "$HOME/cli-called"; exit 2; fi
if [ -n "$CHECK_BUNDLE" ] && [ "$1" != "--version" ]; then
  if [ "\${ELECTRON_RUN_AS_NODE+x}" = x ]; then echo leak > "$HOME/$CHECK_BUNDLE-env"
  else echo clean > "$HOME/$CHECK_BUNDLE-env"; fi
fi
if [ "$1" = "--version" ] && [ "${cli}" = codex ] && [ -f "$HOME/version-failure" ]; then
  unlink "$HOME/version-failure"
  exit 1
fi
if [ -n "$FAKE_ROUTING" ] && [ "$1" = "--version" ]; then
  case "${cli}" in claude) echo 2.1.330 ;; codex) echo 0.179.0 ;; *) echo 1.0.0 ;; esac
  exit 0
fi
if [ "$1" = "--version" ]; then echo "1.0.0"; exit 0; fi
if [ "$1" = login ] && [ "${cli}" = codex ]; then
  case "$CODEX_HOME" in
    "$HOME"/.agent-accounts/codex/*) touch "$CODEX_HOME/demo-ready"; exit 0 ;;
    *) exit 1 ;;
  esac
fi
if [ "$1" = "app-server" ] && [ "$CODEX_HOME" = "$HOME/empty-codex" ]; then
  exec "$NODE_EXECUTABLE" -e '
    require("node:readline").createInterface({ input: process.stdin }).on("line", line => {
      const { id, method } = JSON.parse(line)
      if (id == null) return
      const result = method === "initialize" ? { userAgent: "test" } : { data: [], nextCursor: null, account: null }
      console.log(JSON.stringify({ id, result }))
    })'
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
if [ "${cli}" = agy ] && [ "$1" = acp ]; then
  test -z "$CODEX_HOME$CLAUDE_CONFIG_DIR" && test "$PWD" = "$HOME/work" || exit 2
  echo $$ >> "$HOME/agents"
  exec "$NODE_EXECUTABLE" "$FAKE_AGENT"
fi
if [ "${cli}" = claude ] && [ "$1" = plugin ] && [ -n "$FAKE_ROUTING" ]; then exec "$NODE_EXECUTABLE" "$(dirname "$FAKE_AGENT")/pluginCli.mjs" "$@"; fi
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
    // Chaomao asks to download this. Put it in place, so that the tests need no network.
    const sdk = dir('data/User/globalStorage', process.env.TEST_EXTENSION_ID, 'claude-agent-sdk')
    if (!original.ASK_FOR_SDK) {
      await mkdir(sdk, { recursive: true })
      await symlink(dirname(claudeSdk), resolve(sdk, JSON.parse(await readFile(resolve(dirname(claudeSdk), 'package.json'), 'utf8')).version))
    }
    await writeFile(dir('data/User/settings.json'), JSON.stringify({
      'security.workspace.trust.startupPrompt': 'never',
      'search.exclude': { '**/hidden-search/**': true, '**/*.{tmp,bak}': true }, 'files.exclude': { '**/hidden-files/**': true },
      'workbench.startupEditor': 'none', 'workbench.colorTheme': 'Default Dark+',
      'window.dialogStyle': 'custom', 'window.titleBarStyle': 'custom',
      'telemetry.telemetryLevel': 'off', 'update.mode': 'none', 'editor.minimap.enabled': false,
      'terminal.integrated.profiles.linux': { Test: { path: '/bin/bash', args: ['--noprofile', '--norc'] } },
      'terminal.integrated.defaultProfile.linux': 'Test', 'terminal.integrated.env.linux': { PATH: process.env.PATH, PS1: '$ ' },
      'agentAccounts.codex.usagePolling': false,
      'agentAccounts.antigravity.usagePolling': false
    }))
    const executable = await downloadAndUnzipVSCode({ version })
    const launchArgs = ['--ozone-platform=x11', '--user-data-dir', data, '--extensions-dir', dir('extensions'),
      '--password-store=basic', '--remote-debugging-port=0', '--disable-telemetry']
    launchArgs.push('--disable-gpu')
    const development = await prepare(dir, executable)
    if (suite === 'suite.cjs') {
      await mkdir(dir('work'))
      if (!process.env.INSTALLED_TEST && !process.env.READER_CAPTURE && !process.env.FAKE_ROUTING) await checkBundles(executable, development, dir)
      await writeFile(dir('work/sample.txt'), 'first\nsecond\nthird')
      if (process.env.FAKE_ROUTING) await promisify(execFile)('git', ['init', '-q'], { cwd: dir('work') })
      const png = Buffer.from(responseImage, 'base64')
      await writeFile(dir('work/sample chart.png'), png)
      await writeFile(dir('outside.png'), png)
      await writeFile(dir('outside.txt'), 'one\ntwo\n')
      await writeFile(dir('work/sample.tmp'), '')
      for (const sub of ['node_modules/x', 'hidden-search', 'hidden-files', 'src/ChatPanel']) {
        await mkdir(dir('work', sub), { recursive: true })
        await writeFile(dir('work', sub, sub === 'src/ChatPanel' ? 'index.ts' : 'sample-dep.txt'), '')
      }
      launchArgs.push(dir('work'))
      process.env.FAKE_AGENT = resolve('test/fakes/acpAgent.mjs')
      await mkdir(dir('driver'))
      await writeFile(dir('driver/package.json'), JSON.stringify({
        name: 'account-test-driver', publisher: 'local', version: '1.0.0', engines: { vscode: '^1.106.0' },
        capabilities: { untrustedWorkspaces: { supported: true } },
        activationEvents: ['onStartupFinished'], main: './driver.cjs'
      }))
      await copyFile('test/integration/driver.cjs', dir('driver/driver.cjs'))
      process.env.TEST_SUITE = resolve('test/integration', suite)
      const paths = [dir('driver'), ...[development].flat()]
      for (const restricted of [false, true]) {
        await rm(dir('result'), { force: true })
        const child = spawn(executable, [...launchArgs, '--no-sandbox', '--disable-updates', '--skip-welcome',
          '--skip-release-notes', ...(restricted ? [] : ['--disable-workspace-trust']), ...paths.map(p => '--extensionDevelopmentPath=' + p)],
        { stdio: 'ignore', detached: true, env: { ...process.env, RESTRICTED: restricted ? '1' : '' } })
        const timer = setTimeout(() => { if (child.pid) process.kill(-child.pid, 'SIGKILL') }, 240000)
        try {
          await once(child, 'close')
          const result = await readFile(dir('result'), 'utf8').catch(() => 'Không có kết quả từ Extension Host')
          if (!result.startsWith('PASS ')) throw new Error(result)
          if (restricted) {
            console.log(result + ' · Restricted Mode')
            continue
          }
          if (process.env.FAKE_ROUTING || process.env.ROUTING_SMOKE) {
            console.log(result + (process.env.INSTALLED_TEST ? ' VSIX smoke' : ' routing · fake ACP · 320/480'))
            continue
          }
          if (process.env.READER_CAPTURE) {
            console.log(result + ' · Reader · slash commands · model · 320/480 · dark/light/contrast/custom · reduced motion')
            continue
          }
          console.log(result + (process.env.INSTALLED_TEST ? ' VSIX' : ' source') +
            ' · activate · add · CLI recovery · openTerminal · reuse · Shift · secondary sidebar · hide/show · chat tabs · permission · cancel · reload · cleanup · env · remove · simulated login · quota')
        } finally { clearTimeout(timer) }
      }
      return
    }
    await runTests({
      vscodeExecutablePath: executable, extensionDevelopmentPath: development,
      extensionTestsPath: resolve('test/integration', suite), launchArgs
    })
  } finally {
    process.env = original
    try { await checkProcesses(home) }
    finally { await rm(home, { recursive: true, force: true, maxRetries: 4 }) }
  }
}
