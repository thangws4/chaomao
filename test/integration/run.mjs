import { host, versions } from './host.mjs'

for (const version of versions) {
  await host(version, 'suite.cjs', () => process.cwd())
}
