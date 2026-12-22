import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { createRequire } from 'node:module'

const adapter = createRequire(createRequire(import.meta.url).resolve('@agentclientprotocol/claude-agent-acp/package.json'))
/** The SDK that Chaomao downloads for a user. Tests use the copy from the dependencies. */
export const claudeSdk = adapter.resolve('@anthropic-ai/claude-agent-sdk')

// Run the shipped ESM entries on the selected Electron, with empty temporary
// homes and the fake CLI paths. No session or login is requested.
export async function checkBundles(executable, root, dir) {
  const cwd = dir('work')
  const homes = { CODEX_HOME: dir('empty-codex'), CLAUDE_CONFIG_DIR: dir('empty-claude') }
  for (const home of Object.values(homes)) await mkdir(home)
  for (const provider of ['claude', 'codex']) {
    const entry = join(root, 'dist', 'agents', provider + '.mjs')
    const child = spawn(executable, [entry, '--ozone-platform=x11'], {
      cwd, stdio: ['pipe', 'pipe', 'ignore'], timeout: 12000, killSignal: 'SIGKILL',
      env: { ...process.env, ...homes, CHECK_BUNDLE: provider, ELECTRON_RUN_AS_NODE: '1',
        CHAOMAO_CLAUDE_SDK: claudeSdk, CLAUDE_CODE_EXECUTABLE: dir('bin/claude'), CODEX_PATH: dir('bin/codex') }
    })
    const closed = once(child, 'close')
    child.stdin.on('error', () => {})
    try {
      const lines = createInterface({ input: child.stdout })
      child.stdin.write(JSON.stringify({ id: 1, jsonrpc: '2.0', method: 'initialize',
        params: { protocolVersion: 1, clientCapabilities: {} } }) + '\n')
      let initialized = false
      for await (const line of lines) {
        const message = JSON.parse(line)
        if (message.id !== 1) continue
        initialized = message.result?.protocolVersion === 1 && message.result?.agentCapabilities?.loadSession === true
        break
      }
      assert.ok(initialized, provider + ' initialize')
      const probe = dir(provider + '-env')
      for (let i = 0; i < 100 && !await readFile(probe, 'utf8').catch(() => ''); i++) await wait(20)
      assert.equal((await readFile(probe, 'utf8')).trim(), 'clean', provider + ' CLI env')
    } finally {
      child.kill('SIGKILL')
      await closed
    }
  }
}
