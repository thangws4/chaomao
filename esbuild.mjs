import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { build, context } from 'esbuild'

const require = createRequire(import.meta.url)
const diagramTemplate = resolve('webview/diagram.html')
const mermaidScript = require.resolve('@mermaid-js/tiny')
const diagramDocument = {
  name: 'diagram-document',
  setup(builder) {
    builder.onLoad({ filter: /[\\/]webview[\\/]diagram\.ts$/ }, async ({ path }) => ({
      contents: await readFile(path, 'utf8'), loader: 'ts', resolveDir: dirname(path),
      watchFiles: [diagramTemplate, mermaidScript]
    }))
    builder.onEnd(async result => {
      if (result.errors.length) return
      const [template, library] = await Promise.all([readFile(diagramTemplate, 'utf8'), readFile(mermaidScript, 'utf8')])
      // Hash the exact text that an HTML parser will see after newline normalization.
      const script = `${library}\n${result.outputFiles[0].text}`.replace(/\r\n?/g, '\n').replace(/<\/script/gi, '<\\/script')
      const hash = createHash('sha256').update(script).digest('base64')
      await mkdir('dist/webview', { recursive: true })
      await writeFile('dist/webview/diagram.html', template
        .replace('__DIAGRAM_SCRIPT_HASH__', hash)
        .replace('__DIAGRAM_SCRIPT__', () => script))
    })
  }
}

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
  { entryPoints: ['webview/plan.tsx'], outfile: 'dist/webview/plan.js', loader: { '.ttf': 'file', '.svg': 'file' },
    platform: 'browser', format: 'iife', target: 'chrome120' },
  { entryPoints: ['webview/main.tsx'], outfile: 'dist/webview/main.js',
    platform: 'browser', format: 'iife', target: 'chrome120', loader: { '.ttf': 'file', '.svg': 'file' } },
  { entryPoints: ['webview/diagram.ts'], outfile: 'dist/webview/diagram.js',
    platform: 'browser', format: 'iife', target: 'chrome120', write: false, sourcemap: false, plugins: [diagramDocument] }
]
await Promise.all(entries.map(async entry => {
  const options = { bundle: true, logLevel: watch ? 'info' : 'warning', sourcemap: watch, minify: !watch, ...entry }
  if (watch) await (await context(options)).watch()
  else await build(options)
}))

// The review screenshots are available only in the source tree.
if (!watch) {
  const readme = await readFile('README.md', 'utf8')
  await writeFile('dist/README.md', readme.replace(/<!-- screenshots -->[\s\S]*?<!-- \/screenshots -->\s*/, ''))
}
