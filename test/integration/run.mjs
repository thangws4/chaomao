import { host } from './host.mjs'

for (const version of process.env.VSCODE_VERSION ? [process.env.VSCODE_VERSION] : ['1.95.0', 'stable']) {
  await host(version, 'suite.cjs', () => process.cwd())
}
