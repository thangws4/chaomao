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

// Anthropic's SDK may not be redistributed. The adapter loads the copy that the user downloaded.
const claudeSdk = {
  name: 'claude-sdk',
  setup(builder) {
    const names = ['USAGE_LIMIT_ERROR_PREFIXES', 'deleteSession', 'filterEscalatingDefaultMode', 'forkSession', 'getSessionInfo',
      'getSessionMessages', 'getSubagentMessages', 'importSessionToStore', 'listSessions', 'matchDeniedModels', 'query', 'resolveSettings']
    builder.onResolve({ filter: /^@anthropic-ai\/claude-agent-sdk$/ }, () => ({ path: 'claude-agent-sdk', namespace: 'claude-sdk' }))
    builder.onLoad({ filter: /.*/, namespace: 'claude-sdk' }, () => ({ contents: `
      import { pathToFileURL } from 'node:url'
      const path = process.env.CHAOMAO_CLAUDE_SDK
      delete process.env.CHAOMAO_CLAUDE_SDK
      export const { ${names} } = await import(pathToFileURL(path).href)` }))
  }
}
// The adapter always runs a tool with the input of the agent. This lets the user's version of an edit through.
const editedInput = {
  name: 'edited-input',
  setup(builder) {
    builder.onLoad({ filter: /[\\/]claude-agent-acp[\\/]dist[\\/]permissions[\\/]response\.js$/ }, async ({ path }) => {
      const source = await readFile(path, 'utf8')
      const contents = source.replace(/^( +)input,$/m, "$1input: (toolName === 'Edit' || toolName === 'Write') && response._meta?.['chaomao/input'] || input,")
      if (contents === source) throw new Error('The adapter changed how it answers permission requests')
      return { contents, loader: 'js' }
    })
  }
}
// Claude Code's hooks are functions, so only the adapter can add them.
const editorHooks = {
  name: 'editor-hooks',
  setup(builder) {
    builder.onLoad({ filter: /[\\/]claude-agent-acp[\\/]dist[\\/]v1[\\/]acp-agent\.js$/ }, async ({ path }) => {
      const source = await readFile(path, 'utf8')
      const contents = source.replace('const userProvidedOptions = sessionMeta?.claudeCode?.options;',
        'const userProvidedOptions = withEditorHooks(sessionMeta?.claudeCode?.options, this.client.inner.ctx);')
      if (contents === source) throw new Error('The adapter changed how it reads the options of a session')
      return { contents: `import { withEditorHooks } from ${JSON.stringify(resolve('src/chat/agents/claude/editorHooks.ts'))}\n` + contents, loader: 'js' }
    })
  }
}
const release = /version: '([^']+)',\s+integrity: '([^']+)'/.exec(await readFile('src/chat/claudeSdk.ts', 'utf8'))
if (!(await readFile('pnpm-lock.yaml', 'utf8')).includes(`'@anthropic-ai/claude-agent-sdk@${release[1]}':\n    resolution: {integrity: ${release[2]}}`)) {
  throw new Error('claudeSdkRelease does not match the version that the adapter depends on')
}

const watch = process.argv.includes('--watch')
const entries = [
  ...["claude-agent-acp", "codex-acp"].map(pkg => ({
    entryPoints: [`node_modules/@agentclientprotocol/${pkg}/dist/index.js`],
    outfile: `dist/agents/${pkg.split("-")[0]}.mjs`, platform: "node", target: "node20.18", format: "esm",
    external: ["@openai/codex"], plugins: [claudeSdk, editedInput, editorHooks],
    banner: { js: 'delete process.env.ELECTRON_RUN_AS_NODE;' }
  })),
  { entryPoints: ['src/chat/agents/claude/rewind.ts'], outfile: 'dist/agents/rewind.mjs',
    platform: 'node', target: 'node20.18', format: 'esm', banner: { js: 'delete process.env.ELECTRON_RUN_AS_NODE;' } },
  { entryPoints: ['src/extension.ts'], outfile: 'dist/extension.cjs',
    platform: 'node', format: 'cjs', target: 'node20', external: ['vscode'] },
  { entryPoints: ['webview/chat.tsx'], outfile: 'dist/webview/chat.js', loader: { '.ttf': 'file', '.svg': 'file' },
    platform: 'browser', format: 'iife', target: 'chrome120' },
  { entryPoints: ['webview/plan.tsx'], outfile: 'dist/webview/plan.js', loader: { '.ttf': 'file', '.svg': 'file' },
    platform: 'browser', format: 'iife', target: 'chrome120' },
  { entryPoints: ['webview/changes.tsx'], outfile: 'dist/webview/changes.js',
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
