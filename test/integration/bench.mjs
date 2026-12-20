import { build } from 'esbuild'
import { host } from './host.mjs'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'

const versions = process.env.VSCODE_VERSION ? [process.env.VSCODE_VERSION] : ['1.95.0', 'stable']
const repeat = Number(process.env.REPEAT ?? 3)
const workloads = process.env.LOADS ?? 'idle,yes,cat,unicode'
const hidden = workloads === 'hidden'
const sizes = (process.env.LINES ?? (hidden || workloads === 'pair' ? '10000' : '1000,10000')).split(',').map(Number)
// Each repetition gets a clean renderer. Never overlap the five-PTY load
// with latency measurements, or reuse its heap for the next RSS baseline.
for (const version of versions) {
  for (const lines of sizes) {
    for (let i = 0; i < repeat; i++) await sample(version, lines)
  }
}

async function sample(version, lines) {
  await host(version, 'bench.cjs', async dir => {
    await mkdir(dir('bench'))
    for (const file of ['cdp.mjs', 'capture.mjs', 'collect.mjs']) await copyFile('test/integration/' + file, dir(file))
    await writeFile(dir('bench/package.json'), JSON.stringify({
      name: 'local-bench', main: './main.cjs', publisher: 'local', version: '1.0.0', engines: { vscode: '^1.95.0' }
    }))
    await writeFile(dir('bench.cjs'), "exports.run = () => require('vscode').extensions.getExtension('local.local-bench').activate().then(api => api.run())")
    await build({ entryPoints: ['test/integration/benchHost.ts'], outfile: dir('bench/main.cjs'), platform: 'node',
      bundle: true, minify: true, external: ['vscode'], define: {
        BENCH: JSON.stringify({ workloads, lines })
      } })
    await build({ entryPoints: ['test/integration/benchView.ts'], bundle: true, minify: true, outfile: dir('bench/view.js') })
    if (hidden || workloads === 'pair') {
      const settings = dir('data/User/settings.json')
      const config = JSON.parse(await readFile(settings, 'utf8'))
      config['agentAccounts.terminal.scrollback'] = lines
      await writeFile(settings, JSON.stringify(config))
      await build({ entryPoints: ['test/integration/benchTabs.ts'], bundle: true, minify: true,
        outfile: dir('bench/dist/webview/terminal.js') })
      await mkdir(dir('bench/media'))
      await copyFile('media/accounts.svg', dir('bench/media/accounts.svg'))
    }
    return dir('bench')
  })
}
