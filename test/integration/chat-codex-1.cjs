#!/usr/bin/env node
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { join } = require('node:path')
const { createInterface } = require('node:readline')
const file = name => join(process.env.HOME, name)

// Keep the shipped adapter in the loop. Replace only the runner's temporary CLI.
exports.run = async ({ command, vscode }) => {
  const cli = file('bin/codex')
  const profiles = file('.agent-accounts/codex')
  const demo = fs.readdirSync(profiles).find(dir => fs.existsSync(join(profiles, dir, 'demo-ready')))
  assert.ok(demo)
  fs.renameSync(cli, cli + '.original')
  fs.copyFileSync(__filename, cli)
  fs.chmodSync(cli, 0o700)
  await vscode.workspace.getConfiguration('agentAccounts').update('codex.useDaemon', true, true)
  await command('agentAccounts.openChat', demo)
}

function codex() {
  const args = process.argv.slice(2)
  if (args[0] === '--version') return console.log('codex-cli 0.179.0')
  assert.ok(fs.existsSync(join(process.env.CODEX_HOME, 'demo-ready')))
  assert.equal(process.env.CLAUDE_CONFIG_DIR, undefined)
  if (args[0] !== 'app-server') {
    assert.deepEqual(args, ['--no-daemon', 'resume', 'fake-c3'])
    assert.equal(process.cwd(), file('work'))
    const adapter = Number(fs.readFileSync(file('c3-adapter'), 'utf8'))
    assert.throws(() => process.kill(adapter, 0), { code: 'ESRCH' })
    fs.writeFileSync(file('c3-resumed'), '')
    return
  }
  assert.equal(process.env.ELECTRON_RUN_AS_NODE, undefined)
  const send = message => console.log(JSON.stringify(message))
  const amendment = { acceptWithExecpolicyAmendment: { execpolicy_amendment: ['echo', 'C3'] } }
  const turn = { id: 'turn-c3', status: 'inProgress', items: [] }
  createInterface({ input: process.stdin }).on('line', line => {
    const { id, method, params, result } = JSON.parse(line)
    if (id == null) return
    if (id === 'approval-c3') {
      assert.deepEqual(result, { decision: amendment })
      return send({ method: 'turn/completed', params: { threadId: 'fake-c3', turn: { ...turn, status: 'completed', error: null } } })
    }
    const reply = result => send({ id, result })
    switch (method) {
      case 'initialize': return reply({ userAgent: 'test' })
      case 'account/read':
        assert.notEqual(params.refreshToken, true)
        return reply({ account: { type: 'chatgpt', planType: 'team' } })
      case 'config/read': return reply({ config: {} })
      case 'model/list':
        return reply({ data: [{ id: 'small', model: 'small', displayName: 'Small', description: '', isDefault: true,
          supportedReasoningEfforts: [{ reasoningEffort: 'low', description: 'Low' }], defaultReasoningEffort: 'low' }], nextCursor: null })
      case 'account/rateLimits/read':
        return reply({ rateLimits: { primary: { usedPercent: 42, windowDurationMins: 300 } } })
      case 'thread/start':
        assert.equal(params.cwd, file('work'))
        assert.equal(process.env.INITIAL_AGENT_MODE, undefined)
        assert.equal(process.env.CODEX_CONFIG, undefined)
        fs.writeFileSync(file('c3-adapter'), String(process.ppid))
        return reply({ thread: { id: 'fake-c3', status: { type: 'idle' }, turns: [], cwd: params.cwd },
          model: 'small', cwd: params.cwd, modelProvider: 'openai', approvalPolicy: 'on-request', sandbox: { type: 'readOnly' } })
      case 'turn/start': {
        assert.equal(params.threadId, 'fake-c3')
        assert.equal(params.approvalPolicy, 'on-request')
        assert.equal(params.approvalsReviewer, 'user')
        assert.deepEqual(params.sandboxPolicy, { type: 'readOnly', networkAccess: false })
        reply({ turn })
        const notify = (method, fields) => send({ method, params: { threadId: params.threadId, ...fields } })
        notify('turn/started', { turn })
        notify('account/rateLimits/updated', { rateLimits: { limitId: 'codex', primary: { usedPercent: 43, windowDurationMins: 300 } } })
        notify('turn/plan/updated', { turnId: turn.id, plan: [{ step: 'Codex C3', status: 'completed' }] })
        send({ id: 'approval-c3', method: 'item/commandExecution/requestApproval', params: {
          threadId: params.threadId, turnId: turn.id, itemId: 'echo-c3', command: 'echo C3', cwd: file('work'),
          proposedExecpolicyAmendment: ['echo', 'C3'], availableDecisions: ['accept', amendment, 'cancel']
        } })
        return
      }
      default: return reply({ data: [], nextCursor: null })
    }
  })
}

if (require.main === module) codex()
