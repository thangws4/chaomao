// Answers `claude plugin …` with the shapes of Claude Code 2.1.355, and remembers changes in the test HOME.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const file = join(process.env.HOME, 'plugins.json')
const market = 'claude-plugins-official'
const names = [['frontend-design', 'Create distinctive, production-grade frontend interfaces with high design quality.', 412000], ['code-review', 'Automated code review for pull requests using several specialized agents.', 231000],
  ['commit-commands', 'Commands for git commit workflows, including commit, push and pull request creation.', 98000], ['playwright', 'Browser automation and end-to-end testing.', 87000], ['security-guidance', 'Warns about possible security problems while files are edited.', 9400]]
const state = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { plugins: { ['code-review@' + market]: { scope: 'user', enabled: true, version: '1.2.0' } }, builtin: true }
const [, , , action, ...args] = process.argv
const id = args.at(-1), scope = args[args.indexOf('--scope') + 1]
const finish = value => { writeFileSync(file, JSON.stringify(state)); console.log(JSON.stringify(value)) }
if (action === 'list') {
  const installed = [...Object.entries(state.plugins).map(([id, p]) => ({ id, ...p, hasUserConfig: id.startsWith('code-review') })),
    { id: 'cc-plugin-agents-md@builtin', version: 'unknown', scope: 'user', enabled: state.builtin, displayName: 'AGENTS.md', summary: 'AGENTS.md as project instructions', defaultEnabled: true }]
  finish(args.includes('--available') ? { installed, available: names.map(([name, description, installCount]) =>
    ({ pluginId: name + '@' + market, name, description, marketplaceName: market, installCount })).filter(p => !state.plugins[p.pluginId]) } : installed)
} else if (action === 'marketplace') finish(args[0] === 'list' ? [{ name: market, source: 'github', repo: 'anthropics/claude-plugins-official' }] : { outcome: 'ok' })
else {
  if (action === 'install') state.plugins[id] = { scope, enabled: true, version: '1.0.0' }
  else if (action === 'uninstall') delete state.plugins[id]
  else if (id.endsWith('@builtin')) state.builtin = action === 'enable'
  else if (action !== 'update') state.plugins[id].enabled = action === 'enable'
  finish({ outcome: 'ok', ...(action === 'update' && { updateOutcome: 'up_to_date' }) })
}
