import { writeFileSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'

// Replay the C0 call up to the permission boundary. Only rejection was
// captured. The persistent option and both success paths are synthetic.
function permission(expected) {
  return ({ fixture, update, sessionId, send, done }) => {
    const messages = fixture('claude-perm')
    const request = messages.find(m => m.method === 'session/request_permission')
    const { toolCall, options } = request.params
    for (const m of messages.slice(0, messages.indexOf(request))) {
      if (m.method === 'session/update') update(m.params.update)
      if (m.method === 'quota/status_update') send(m)
    }
    if (expected === 'remember') options.unshift({ optionId: 'remember', name: 'Remember', kind: 'allow_always' })
    send({ ...request, params: { ...request.params, sessionId } })
    return ({ id, result }) => {
      if (id !== 0 || result?.outcome?.outcome !== 'selected' || result.outcome.optionId !== expected) process.exit(20)
      if (expected === 'reject') {
        for (const m of messages.slice(messages.indexOf(request) + 1)) {
          if (m.method === 'session/update') update(m.params.update)
        }
      } else update({ sessionUpdate: 'tool_call_update', toolCallId: toolCall.toolCallId, status: 'completed' })
      done('end_turn')
    }
  }
}

// Synthetic mode requests matching the pinned adapter's permission options.
function mode(name, ids, target) {
  return ({ sessionId, send, update, done }) => {
    const options = ids.map(optionId => ({ optionId, name: optionId,
      kind: optionId === 'reject' ? 'reject_once' : optionId === 'allow-once' || optionId === 'exit-plan-default' ?
        'allow_once' : 'allow_always' }))
    send({ id: 0, method: 'session/request_permission', params: { sessionId, options,
      toolCall: { name, title: name, kind: 'switch_mode', toolCallId: 'mode' } } })
    return ({ result }) => {
      if (!ids.includes(result?.outcome?.optionId)) process.exit(21)
      update({ sessionUpdate: 'current_mode_update', currentModeId: target })
      done('end_turn')
    }
  }
}

// The adapter ends the turn when the user keeps planning.
const plan = '# Gift card support\n\nLet customers apply a gift card balance.\n\n1. **Model:** Add a `GiftCard` type in `src/checkout/giftCard.ts`.\n2. **Apply balance:** Subtract the balance in `pricing.ts`, never below zero.\n3. **UI:** Show the balance in the cart.\n'
function review({ sessionId, send, update, done }) {
  const options = [['exit-plan-auto', 'Yes, and use auto mode', 'allow_always'], ['exit-plan-default', 'Yes, manually approve edits', 'allow_once'], ['reject', 'No, keep planning', 'reject_once']]
    .map(([optionId, name, kind]) => ({ optionId, name, kind }))
  update({ sessionUpdate: 'tool_call', toolCallId: 'plan', kind: 'switch_mode', title: 'Approve Plan', status: 'pending', rawInput: { plan } })
  send({ id: 0, method: 'session/request_permission', params: { sessionId, options, toolCall: { toolCallId: 'plan', title: 'Approve Plan', rawInput: { plan } } } })
  return ({ result }) => {
    const option = result?.outcome?.optionId
    update({ sessionUpdate: 'tool_call_update', toolCallId: 'plan', status: option === 'reject' ? 'failed' : 'completed' })
    if (option === 'reject') return done('cancelled')
    // Like the pinned adapter, a model without Auto mode ends in Accept Edits.
    update({ sessionUpdate: 'current_mode_update', currentModeId: option !== 'exit-plan-auto' ? 'default' : process.env.FAKE_NO_AUTO ? 'acceptEdits' : 'auto' })
    done('end_turn')
  }
}

// The first card of a Write knows only the new text. The request has the file that it replaces.
function write({ sessionId, send, update, done }) {
  const call = { toolCallId: 'write', title: 'Write notes.txt' }
  const content = oldText => [{ type: 'diff', path: 'sample.txt', oldText, newText: 'new\n' }]
  update({ sessionUpdate: 'tool_call', ...call, kind: 'edit', status: 'pending', content: content(null) })
  send({ id: 0, method: 'session/request_permission', params: { sessionId, toolCall: { ...call, content: content('one\ntwo\nthree\n') },
    options: [{ optionId: 'allow-once', name: 'Yes', kind: 'allow_once' }, { optionId: 'reject', name: 'No', kind: 'reject_once' }] } })
  return () => done('end_turn')
}

// A command as the pinned adapter reports it: the title is the command, and the input has its description.
function command({ sessionId, send, update, done }) {
  const rawInput = { command: "npm test -- --run && rg -n 'free shipping' src | head -20", description: 'Run the test suite' }
  update({ sessionUpdate: 'tool_call', toolCallId: 'test', kind: 'execute', title: rawInput.command, status: 'pending', rawInput, content: [{ type: 'content', content: { type: 'text', text: rawInput.description } }] })
  send({ id: 0, method: 'session/request_permission', params: { sessionId, toolCall: { toolCallId: 'test', title: rawInput.command, rawInput },
    options: [['allow-once', 'Yes', 'allow_once'], ['allow-with-updates', "Yes, and don't ask again for npm test commands", 'allow_always'], ['reject', 'No', 'reject_once']].map(([optionId, name, kind]) => ({ optionId, name, kind })) } })
  return ({ result }) => {
    const allowed = result?.outcome?.optionId === 'allow-once'
    const text = allowed ? ['> coffee-shop@1.4.0 test', '> vitest run', '', ' ✓ src/cart/pricing.test.ts (3)', ' ✓ src/cart/shipping.test.ts (2)', '', ' Test Files  2 passed (2)', '      Tests  5 passed (5)', '   Start at  09:40:03', '   Duration  202ms (transform 55%, import 34%)'].join('\n') : 'The user refused.'
    update({ sessionUpdate: 'tool_call_update', toolCallId: 'test', status: allowed ? 'completed' : 'failed', content: [{ type: 'content', content: { type: 'text', text } }] })
    update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: allowed ? 'All 5 tests pass.' : 'I will wait.' } })
    done('end_turn')
  }
}

// Files that a shell command writes. The CLI reports no diff for them, only for its own edit tool.
async function shell({ update, done }) {
  const step = async (toolCallId, kind, title, write, content = []) => {
    await wait(400)
    update({ sessionUpdate: 'tool_call', toolCallId, kind, title, status: 'pending', rawInput: kind === 'execute' ? { command: title, description: 'Update the page' } : {} })
    write()
    update({ sessionUpdate: 'tool_call_update', toolCallId, status: 'completed', content })
  }
  await step('create', 'execute', 'cat > page.html', () => writeFileSync('page.html', '<h1>Hello</h1>\n<p>Text</p>\n'))
  await step('edit', 'edit', 'Write notes.txt', () => writeFileSync('notes.txt', 'note\n'), [{ type: 'diff', path: process.cwd() + '/notes.txt', oldText: null, newText: 'note\n' }])
  await step('change', 'execute', 'sed -i s/Text/New/ page.html', () => writeFileSync('page.html', '<h1>Hello</h1>\n<p>New</p>\n'))
  update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'I created `page.html` in the project folder. Open it with `xdg-open page.html`. `missing.html` does not exist, and `src/index.ts:1` has a line.' } })
  done('end_turn')
}

// Two conversations in one folder. The first one runs a slow command while the second one works.
async function slowShell({ update, done }) {
  update({ sessionUpdate: 'tool_call', toolCallId: 'slow', kind: 'execute', title: 'npm run generate', status: 'pending', rawInput: {} })
  await wait(400)
  writeFileSync('generated.txt', 'by the first\n')
  await wait(2400)
  update({ sessionUpdate: 'tool_call_update', toolCallId: 'slow', status: 'completed', content: [] })
  done('end_turn')
}
async function otherShell({ update, done }) {
  const step = async (toolCallId, kind, title, write, content = []) => {
    update({ sessionUpdate: 'tool_call', toolCallId, kind, title, status: 'pending', rawInput: {}, content })
    await wait(300)
    write()
    await wait(100)
    update({ sessionUpdate: 'tool_call_update', toolCallId, status: 'completed' })
    await wait(100)
  }
  await wait(700)
  await step('look', 'execute', 'ls', () => {})
  await step('edit', 'edit', 'Write edited.txt', () => writeFileSync('edited.txt', 'by the second\n'), [{ type: 'diff', path: process.cwd() + '/edited.txt', oldText: null, newText: 'by the second\n' }])
  await step('shell', 'execute', 'echo > shell.txt', () => writeFileSync('shell.txt', 'by the second\n'))
  done('end_turn')
}

// A command that goes on in the background after its call and after the turn.
async function background({ update, done }) {
  update({ sessionUpdate: 'tool_call', toolCallId: 'job', kind: 'execute', title: 'node job.js', status: 'pending', rawInput: {} })
  await wait(100)
  update({ sessionUpdate: 'tool_call_update', toolCallId: 'job', _meta: { claudeCode: { toolResponse: { backgroundTaskId: 'job' } } } })
  update({ sessionUpdate: 'tool_call_update', toolCallId: 'job', status: 'completed', content: [] })
  await wait(200)
  writeFileSync('early.txt', '1')
  await wait(300)
  update({ sessionUpdate: 'tool_call', toolCallId: 'mcp', kind: 'other', title: 'mcp__files__write', status: 'pending', rawInput: { path: 'mcp.txt' } })
  await wait(100)
  writeFileSync('mcp.txt', '1')
  update({ sessionUpdate: 'tool_call_update', toolCallId: 'mcp', title: 'mcp__files__write', status: 'completed', content: [] })
  done('end_turn')
  await wait(400)
  writeFileSync('after.txt', '1')
  await wait(100)
  update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'job ended' } })
}

// The hooks that esbuild.mjs adds to the adapter.
const fileTool = ({ send, update, done }) => {
  send({ id: 0, method: 'chaomao/tool', params: { event: 'before', path: process.cwd() + '/a.ts', edits: false } })
  return ({ result }) => {
    update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: JSON.stringify(result) } })
    done('end_turn')
  }
}

export default {
  'file-tool': fileTool,
  'claude-shell': shell,
  'claude-slow-shell': slowShell,
  'claude-other-shell': otherShell,
  'claude-background': background,
  // The CLI predicts the next message after the end of the turn.
  async 'claude-suggest'({ suggests, update, done }) {
    update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'The tests pass.' } })
    done('end_turn')
    await wait(50)
    if (suggests) update({ sessionUpdate: 'prompt_suggestions_update', suggestions: [{ prompt: [{ type: 'text', text: 'Commit the change and open a pull request' }] }] })
  },
  'claude-plan': review,
  'claude-command': command,
  'claude-write': write,
  'claude-enter': mode('EnterPlanMode', ['allow-once', 'reject'], 'plan'),
  'claude-exit': mode('ExitPlanMode', ['exit-plan-auto', 'exit-plan-bypass', 'exit-plan-accept-edits',
    'exit-plan-default', 'reject'], 'default'),
  'claude-mismatch': mode('EnterPlanMode', ['allow-once', 'reject'], 'auto'),
  'claude-auto-outside-switch': ({ update, done }) => {
    update({ sessionUpdate: 'current_mode_update', currentModeId: 'acceptEdits' })
    done('end_turn')
  },
  // 0.118.1 main-thread NotebookEdit: kind `other`, no tool name, write grant that can set acceptEdits.
  'claude-notebook': ({ sessionId, send, update, done }) => {
    const options = [['allow-with-updates', 'allow_always'], ['allow-once', 'allow_once'], ['reject', 'reject_once']]
      .map(([optionId, kind]) => ({ optionId, name: optionId, kind }))
    send({ id: 0, method: 'session/request_permission', params: { sessionId, options,
      toolCall: { title: 'NotebookEdit', kind: 'other', toolCallId: 'notebook' } } })
    return ({ result }) => {
      if (result?.outcome?.optionId === 'allow-with-updates') process.exit(22)
      update({ sessionUpdate: 'tool_call_update', toolCallId: 'notebook', status: 'completed' })
      done('end_turn')
    }
  },
  'claude-reject': permission('reject'),
  'claude-once': permission('allow-once'),
  'claude-always': permission('remember'),
  'claude-limit': ({ fail }) => fail({ code: -32603, message: 'private detail', data: {
    errorKind: 'rate_limit', rateLimit: { status: 'rejected', rateLimitType: 'five_hour', utilization: 1 } } }),
  'claude-quota': ({ fail }) => fail({ code: -32003, message: 'private detail' }),
  'claude-logout': ({ send }) => send({ method: '_auth/status_update', params: { authStatus: { kind: 'none' } } }),
  'claude-child'({ update, done }) {
    update({ sessionUpdate: 'tool_call', name: 'Agent', toolCallId: 'child', status: 'pending', title: 'Task', kind: 'think' })
    update({ sessionUpdate: 'tool_call_update', toolCallId: 'child',
      rawInput: { subagent_type: 'Explore', description: 'Trace', prompt: 'private instruction' } })
    update({ sessionUpdate: 'tool_call_update', toolCallId: 'child', status: 'completed', rawOutput: 'private result' })
    update({ sessionUpdate: 'subagent_update', sessionId: 'nested', title: 'Plan', description: 'Outline', state: { state: 'running' } })
    update({ sessionUpdate: 'subagent_update', sessionId: 'nested', state: { state: 'idle', stopReason: 'cancelled' } })
    update({ sessionUpdate: 'tool_call', toolCallId: 'other', title: 'Read', _meta: { claudeCode: { toolName: 'Task' } },
      rawInput: { name: 'Search' } })
    update({ sessionUpdate: 'tool_call_update', toolCallId: 'other', status: 'failed' })
    done('end_turn')
  }
}
