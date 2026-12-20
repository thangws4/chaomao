import { resolveCliPathFromVSCodeExecutablePath } from '@vscode/test-electron'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { resolve } from 'node:path'
import { readFile } from 'node:fs/promises'
import { host } from './host.mjs'

const manifest = JSON.parse(await readFile('package.json', 'utf8'))
const vsix = resolve(manifest.name + '-' + manifest.version + '.vsix')
await host(process.env.VSCODE_VERSION ?? 'stable', 'suite.cjs', async (dir, executable) => {
  const cli = resolveCliPathFromVSCodeExecutablePath(executable)
  await promisify(execFile)(cli, ['--extensions-dir', dir('extensions'), '--user-data-dir', dir('data'),
    '--install-extension', vsix], { timeout: 60000, env: { ...process.env } })
  process.env.INSTALLED_TEST = '1'
  return []
})
