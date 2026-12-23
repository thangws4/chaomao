import { cp, mkdir, rm, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { host } from './host.mjs'

// `--editor` checks the ways between the chat and the editor instead.
const editor = process.argv.includes('--editor')
const output = resolve(process.env.ROUTING_CAPTURE || (editor ? 'out/editor' : 'out/routing'))
await mkdir(output, { recursive: true })
await rm(resolve(output, 'error.log'), { force: true })
await host(process.env.VSCODE_VERSION ?? '1.106.0', 'suite.cjs', async dir => {
  process.env.FAKE_ROUTING = dir('events')
  process.env.ROUTING_CAPTURE = output
  if (editor) process.env.EDITOR_SUITE = '1'
  process.env.ROUTING_FIRST = randomUUID()
  await rm(dir('version-failure'))
  for (const name of ['package.json', 'package.nls.json', 'dist', 'media', 'README.md']) {
    await cp(resolve(name), dir('demo', name), { recursive: true })
  }
  // Use the production host, webview and launchSpec, replacing only the ACP
  // entry points in this disposable extension and seeding disposable accounts.
  for (const name of ['claude', 'codex']) {
    await writeFile(dir('demo/dist/agents', name + '.mjs'), 'await import(process.env.FAKE_AGENT)\n')
  }
  await writeFile(dir('demo/dist/agents/rewind.mjs'), `import { writeFileSync } from 'node:fs'
const [, , , , apply] = process.argv
if (apply) writeFileSync('rewound.txt', '')
console.log(JSON.stringify({ canRewind: true, ...(!apply && { filesChanged: [process.cwd() + '/page.html', process.cwd() + '/rewound.txt'] }) }))
`)
  await cp(dir('demo/dist/extension.cjs'), dir('demo/dist/production.cjs'))
  await cp(resolve('test/integration/routing-seed.cjs'), dir('demo/dist/extension.cjs'))
  return dir('demo')
})
