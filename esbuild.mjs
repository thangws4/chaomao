import { readFile, writeFile } from 'node:fs/promises'
import { build, context } from 'esbuild'

const watch = process.argv.includes('--watch')
const entries = [
  ...["claude-agent-acp", "codex-acp"].map(pkg => ({
    entryPoints: [`node_modules/@agentclientprotocol/${pkg}/dist/index.js`],
    outfile: `dist/agents/${pkg.split("-")[0]}.mjs`, platform: "node", target: "node20.18", format: "esm",
    external: ["@openai/codex", "@anthropic-ai/claude-agent-sdk-*"],
    banner: { js: 'delete process.env.ELECTRON_RUN_AS_NODE;' }
  })),
  { entryPoints: ['src/extension.ts'], outfile: 'dist/extension.cjs',
    platform: 'node', format: 'cjs', target: 'node20', external: ['vscode'] },
  { entryPoints: ['webview/chat.tsx'], outfile: 'dist/webview/chat.js', loader: { '.ttf': 'file', '.svg': 'file' },
    platform: 'browser', format: 'iife', target: 'chrome120' },
  { entryPoints: ['webview/main.tsx'], outfile: 'dist/webview/main.js',
    platform: 'browser', format: 'iife', target: 'chrome120', loader: { '.ttf': 'file', '.svg': 'file' } }
]
await Promise.all(entries.map(async entry => {
  const options = { ...entry, bundle: true, logLevel: watch ? 'info' : 'warning', sourcemap: watch, minify: !watch }
  if (watch) await (await context(options)).watch()
  else await build(options)
}))

// The review screenshots are available only in the source tree.
if (!watch) {
  const readme = await readFile('README.md', 'utf8')
  await writeFile('dist/README.md', readme.replace(/<!-- screenshots -->[\s\S]*?<!-- \/screenshots -->\s*/, ''))
}
