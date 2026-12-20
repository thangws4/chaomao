import { build, context } from 'esbuild'

const watch = process.argv.includes('--watch')
const entries = [
  { entryPoints: ['src/extension.ts'], outfile: 'dist/extension.cjs',
    platform: 'node', format: 'cjs', target: 'node20', external: ['vscode'] },
  { entryPoints: ['webview/terminal.ts'], outfile: 'dist/webview/terminal.js',
    platform: 'browser', format: 'iife', target: 'chrome120' },
  { entryPoints: ['webview/main.tsx'], outfile: 'dist/webview/main.js',
    platform: 'browser', format: 'iife', target: 'chrome120', loader: { '.ttf': 'file', '.svg': 'file' } }
]
await Promise.all(entries.map(async entry => {
  const options = { ...entry, bundle: true, logLevel: 'info', sourcemap: watch, minify: !watch }
  if (watch) await (await context(options)).watch()
  else await build(options)
}))
