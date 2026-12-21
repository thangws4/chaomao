import { cp, mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { host } from './host.mjs'

if (process.argv.includes('--chat')) {
  const output = resolve('docs/reviews/chat-c5')
  await mkdir(output, { recursive: true })
  await host('1.95.0', 'suite.cjs', () => {
    process.env.CHAT_UI_CAPTURE = output
    return process.cwd()
  })
} else {
  await mkdir('docs/reviews/phase-6', { recursive: true })
  await host('1.95.0', 'visual.cjs', async dir => {
    // Bản sao chỉ dành cho test, không sửa dist hoặc manifest trong repo.
    for (const name of ['package.json', 'package.nls.json', 'dist', 'media', 'README.md']) {
      await cp(resolve(name), dir('demo', name), { recursive: true })
    }
    await cp('test/integration/seed.cjs', dir('demo/dist/extension.cjs'))
    await cp('dist/extension.cjs', dir('demo/dist/production.cjs'))
    return dir('demo')
  })
}
