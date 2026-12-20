import { host } from './host.mjs'

await host(process.env.VSCODE_VERSION ?? '1.95.0', 'suite.cjs', () => process.cwd())
