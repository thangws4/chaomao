const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

// The shipped ACP adapter and Agent SDK run unmodified. Only the CLI in the
// disposable test HOME is simulated. No real auth, persistence or tools.
function fakeClaude() {
  const fs = require('node:fs')
  const home = process.env.HOME
  const args = process.argv.slice(2)
  const print = message => console.log(JSON.stringify(message))
  if (args[0] === '--version') return console.log('2.1.327 (Claude Code)')
  if (process.env.CLAUDE_CONFIG_DIR || process.env.CODEX_HOME) process.exit(2)
  if (args[0] === 'auth' && args[1] === 'status') return print({ loggedIn: true, subscriptionType: 'pro' })
  if (process.cwd() !== home + '/work') process.exit(3)
  const marker = home + '/claude-session'
  if (args[0] === '--resume') {
    const { pid, session } = JSON.parse(fs.readFileSync(marker))
    if (args.length !== 2 || args[1] !== session || !session) process.exit(4)
    try { process.kill(pid, 0); process.exit(5) } catch (error) {
      if (error.code !== 'ESRCH') throw error
    }
    fs.writeFileSync(home + '/claude-resumed', 'ok')
    return
  }
  if (process.env.ELECTRON_RUN_AS_NODE || args.includes('--allow-dangerously-skip-permissions') ||
      args.includes('--dangerously-skip-permissions') || !args.some(a => a.startsWith('--session-id='))) process.exit(6)
  let mode = args.find(a => a.startsWith('--permission-mode='))?.split('=')[1]
  const session = args.find(a => a.startsWith('--session-id=')).slice('--session-id='.length)
  fs.writeFileSync(marker, JSON.stringify({ pid: process.ppid, session }))
  const model = { value: 'haiku', displayName: 'Haiku', description: 'Test', supportsAutoMode: true }
  require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
    const { type, request_id, request } = JSON.parse(line)
    if (type === 'control_request') {
      if (request.subtype === 'set_permission_mode') mode = request.mode
      const response = request.subtype === 'initialize'
        ? { models: [model], commands: [], agents: [], account: { subscriptionType: 'pro' }, mcp_servers_applied: true } : {}
      print({ type: 'control_response', response: { subtype: 'success', request_id, response } })
    }
    if (type === 'user') {
      // A new conversation starts in Auto.
      if (mode !== 'auto') process.exit(7)
      const usage = { input_tokens: 42, output_tokens: 3, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }
      print({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed_warning', rateLimitType: 'five_hour',
        utilization: 0.83, resetsAt: Math.round(Date.now() / 1000) + 600 } })
      print({ type: 'assistant', parent_tool_use_id: null, session_id: session,
        message: { id: 'test', role: 'assistant', model: 'haiku', content: [{ type: 'text', text: 'Claude ready' }], usage } })
      print({ type: 'result', subtype: 'success', is_error: false, result: 'Claude ready',
        session_id: session, usage, total_cost_usd: 0, num_turns: 1, permission_denials: [] })
    }
  })
}

exports.run = async ({ command, choose, until, interact, vscode }) => {
  const file = name => path.join(process.env.HOME, name)
  const cli = file('bin/claude')
  const original = fs.readFileSync(cli)
  const stage = file('claude-stage')
  const action = 'chat-claude.mjs'
  assert.match(path.basename(process.env.HOME), /^agent-host-/)
  assert.match(original.toString(), /CHECK_BUNDLE/)
  try {
    fs.writeFileSync(cli, '#!/usr/bin/env node\n(' + fakeClaude.toString() + ')()\n')
    for (const name of ['addAccount', 'openChat']) {
      fs.writeFileSync(stage, name)
      await choose(name, action)
    }
    fs.writeFileSync(stage, 'prompt')
    await interact(action)
    await command('agentAccounts.chat.resume')
    await until(() => fs.existsSync(file('claude-resumed')), 'Claude không resume đúng phiên sau khi dừng ACP')
    fs.writeFileSync(stage, 'remove')
    await choose('remove', action)
  } finally {
    vscode.window.terminals.find(t => t.name === 'Claude · C2')?.dispose()
    fs.writeFileSync(cli, original)
    for (const name of ['claude-stage', 'claude-session', 'claude-resumed']) fs.rmSync(file(name), { force: true })
  }
}
