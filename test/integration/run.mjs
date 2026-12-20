import { runTests } from '@vscode/test-electron'
import { resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtemp, rm } from 'node:fs/promises'

const home = await mkdtemp(resolve(tmpdir(), 'agent-host-'))
try {
  for (const key of ['CLAUDE_CONFIG_DIR', 'CLAUDE_SECURESTORAGE_CONFIG_DIR', 'CODEX_HOME',
    'CODEX_SQLITE_HOME', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_STATE_HOME', 'XDG_CACHE_HOME',
    'DBUS_SESSION_BUS_ADDRESS']) delete process.env[key]
  Object.assign(process.env, { HOME: home, USERPROFILE: home, AGENT_ACCOUNTS_TEST: 'present' })
  await runTests({
    version: process.env.VSCODE_VERSION ?? '1.95.0',
    extensionDevelopmentPath: process.cwd(),
    extensionTestsPath: resolve('test/integration/suite.cjs'),
    launchArgs: ['--disable-extensions', '--user-data-dir', resolve(home, 'data'), '--extensions-dir', resolve(home, 'extensions')],
    extensionTestsEnv: { HOME: home, USERPROFILE: home }
  })
} finally {
  await rm(home, { recursive: true, force: true })
}
