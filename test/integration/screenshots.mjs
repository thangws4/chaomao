import { cp, mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { host, versions } from './host.mjs'

for (const version of versions) {
  if (process.argv.includes('--reader')) {
    const output = resolve(process.env.READER_CAPTURE || 'out/screenshots/reader', version)
    await mkdir(output, { recursive: true })
    await host(version, 'suite.cjs', () => {
      process.env.READER_CAPTURE = output
      return process.cwd()
    })
    continue
  }
  const chat = process.argv.includes('--chat')
  const output = resolve('out/screenshots', chat ? 'chat' : 'accounts', version)
  await mkdir(output, { recursive: true })
  if (chat) {
    await host(version, 'suite.cjs', () => {
      process.env.CHAT_UI_CAPTURE = output
      return process.cwd()
    })
    if (process.argv.includes('--review')) {
      await cp(output, resolve('docs/reviews/chat-d3'), { recursive: true })
    }
    continue
  }
  await host(version, 'visual.cjs', async dir => {
    process.env.ACCOUNTS_UI_CAPTURE = output
    // Bản sao chỉ dành cho test, không sửa dist hoặc manifest trong repo.
    for (const name of ['package.json', 'package.nls.json', 'dist', 'media', 'README.md']) {
      await cp(resolve(name), dir('demo', name), { recursive: true })
    }
    await cp('test/integration/seed.cjs', dir('demo/dist/extension.cjs'))
    await cp('dist/extension.cjs', dir('demo/dist/production.cjs'))
    return dir('demo')
  })
}
