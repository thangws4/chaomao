import { resolveCliPathFromVSCodeExecutablePath } from '@vscode/test-electron'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { resolve } from 'node:path'
import { mkdir, readFile, stat } from 'node:fs/promises'
import { host, versions } from './host.mjs'

const manifest = JSON.parse(await readFile('package.json', 'utf8'))
const vsix = resolve(manifest.name + '-' + manifest.version + '.vsix')
const { size } = await stat(vsix)
if (size > 5_000_000) throw Error('VSIX vượt giới hạn 5 MB')
console.log('VSIX · ' + size + ' bytes')
for (const version of versions) {
  await host(version, 'suite.cjs', async (dir, executable) => {
    const cli = resolveCliPathFromVSCodeExecutablePath(executable)
    await promisify(execFile)(cli, ['--ozone-platform=x11', '--extensions-dir', dir('extensions'),
      '--user-data-dir', dir('data'), '--install-extension', vsix], { timeout: 60000, env: { ...process.env } })
    if (process.argv.includes('--routing')) process.env.ROUTING_SMOKE = '1'
    if (process.argv.includes('--reader')) {
      const output = resolve('out/screenshots/installed-reader', version)
      await mkdir(output, { recursive: true })
      process.env.READER_CAPTURE = output
    }
    process.env.INSTALLED_TEST = manifest.version
    return []
  })
}
