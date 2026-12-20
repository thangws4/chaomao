import { runTests } from '@vscode/test-electron'
import { resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtemp, rm } from 'node:fs/promises'

const home = await mkdtemp(resolve(tmpdir(), 'agent-host-'))
try {
  await runTests({
    extensionDevelopmentPath: process.cwd(),
    extensionTestsPath: resolve('test/integration/suite.cjs'),
    launchArgs: ['--disable-extensions', '--user-data-dir', resolve(home, 'data'), '--extensions-dir', resolve(home, 'extensions')],
    extensionTestsEnv: { HOME: home, USERPROFILE: home }
  })
} finally {
  await rm(home, { recursive: true, force: true })
}
