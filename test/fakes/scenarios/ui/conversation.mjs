import { join } from 'node:path'
import { responseImage } from '../../responseImage.mjs'

export const ganttSource = `gantt
    title Lịch phát triển tính năng
    dateFormat YYYY-MM-DD
    axisFormat %d/%m
    section Phát triển
    Thiết kế     :a, 2026-12-22, 2d
    Triển khai   :b, after a, 3d
    section Kiểm thử
    Kiểm thử     :c, after b, 2d
    Phát hành    :milestone, after c, 0d
`

// Message order recorded from Claude Code 2.1.354 when a background command ends.
const cli = (send, sessionId, message) => send({ method: '_claude/sdkMessage', params: { sessionId, message } })
function startOwnTurn({ send, sessionId, update }) {
  cli(send, sessionId, { type: 'system', subtype: 'session_state_changed', state: 'running' })
  cli(send, sessionId, { type: 'system', subtype: 'init' })
  update({ sessionUpdate: 'tool_call', toolCallId: 'own', kind: 'execute', title: 'cat results.log', status: 'in_progress' })
  return status => {
    update({ sessionUpdate: 'tool_call_update', toolCallId: 'own', status })
    cli(send, sessionId, { type: 'result', num_turns: 1, is_error: status === 'failed', origin: { kind: 'task-notification' } })
    cli(send, sessionId, { type: 'system', subtype: 'session_state_changed', state: 'idle' })
  }
}

// Synthetic ACP traffic only. Permission requests never execute the command.
const text = text => ({ type: 'text', text })
const reply = value => ({ sessionUpdate: 'agent_message_chunk', content: text(value) })
const ask = (sessionId, id, title) => ({
  id, method: 'session/request_permission', params: {
    sessionId, toolCall: { toolCallId: String(id), title, kind: 'execute' },
    options: ['allow_once', 'allow_always', 'reject_once', 'reject_always'].map(kind => ({
      kind, optionId: 'choice-' + kind, name: kind
    }))
  }
})
export default {
  'Fix the countdown and check edge cases.'({ update, done }) {
    update({ sessionUpdate: 'available_commands_update', availableCommands: [
      { name: 'help', description: 'Help by topic' },
      { name: 'status', description: 'Show session status' },
      { name: 'status', description: 'Duplicate' }
    ] })
    update({ sessionUpdate: 'agent_thought_chunk', content: text('Check how the countdown rounds.') })
    for (const [kind, title] of [['search', 'minutesLeft'], ['read', 'src/timer.ts'],
      ['edit', 'src/timer.ts'], ['execute', 'pnpm test']]) {
      update({ sessionUpdate: 'tool_call', toolCallId: kind, title, kind, status: 'completed',
        content: kind === 'edit' ? [{ type: 'diff', path: title, oldText: 'Math.floor(ms / 60000)', newText: 'Math.ceil(ms / 60000)' }] : [] })
    }
    update(reply('Updated `minutesLeft` so **30 seconds** remaining still shows as one minute.\n\n' +
      '```ts\nconst minutes = Math.ceil(ms / 60000)\nreturn Math.max(0, minutes)\n```\n\nAll 3 tests passed.'))
    done('end_turn')
  },
  'ui-copy-response'({ update, done }) {
    update(reply('First, read **the timer**.'))
    update({ sessionUpdate: 'tool_call', toolCallId: 'copy-response', kind: 'read', title: 'Inspect timer', status: 'completed' })
    update(reply('Then run `pnpm test`.'))
    update({ sessionUpdate: 'notice', severity: 'info', title: 'A background operation completed.' })
    done('end_turn')
  },
  'ui-reader-steps'({ update, done }) {
    for (let i = 1; i <= 8; i++) {
      update({ sessionUpdate: 'tool_call', toolCallId: 'step-' + i, kind: 'read', title: i + '.ts', status: 'completed' })
    }
    done('end_turn')
  },
  async 'ui-reader-columns'({ update, done, gate }) {
    update(reply('I’ll check the timer and run the project tests.'))
    const tool = (toolCallId, title, status, kind = 'execute') =>
      update({ sessionUpdate: 'tool_call', toolCallId, title, kind, status })
    tool('timer-source', 'src/timer.ts', 'completed', 'read')
    tool('suite', 'pnpm test --filter countdown --reporter verbose --runInBand --coverage', 'in_progress')
    await gate('suite')
    tool('typecheck', 'pnpm typecheck', 'in_progress')
    await gate('typecheck')
    update({ sessionUpdate: 'tool_call_update', toolCallId: 'suite', status: 'failed' })
    update({ sessionUpdate: 'tool_call_update', toolCallId: 'typecheck', status: 'completed' })
    tool('retry', 'pnpm test --filter countdown', 'failed')
    tool('logs', 'test/results/countdown.log', 'completed', 'read')
    update(reply('Type checking passed. The countdown test failed twice.'))
    update({ ...reply('The timer rounds down at **30 seconds**.'), messageId: 'diagnosis' })
    done('end_turn')
  },
  async 'ui-reader-table'({ update, done, gate }) {
    update({ sessionUpdate: 'agent_thought_chunk', content: text('Check the extension manifest before running the validation scripts.') })
    for (const title of ['pnpm typecheck', 'pnpm lint', 'pnpm test']) {
      update({ sessionUpdate: 'tool_call', toolCallId: title, title, kind: 'execute', status: 'completed' })
    }
    update(reply('The working tree passed the focused checks.\n\n'))
    await gate('table')
    update(reply('| Command | Result |\n|---|---|\n| `pnpm typecheck` | No errors |\n| `pnpm lint` | No warnings |\n| `pnpm test` | All focused tests passed |\n\n' +
      'No provider credentials were used.'))
    await gate('finish')
    done('end_turn')
  },
  'ui-table'({ update, done }) {
    update(reply('| # | Mức | Lỗi | Vị trí | Sửa trong 0.7.6 |\n|---|---|---|---|---|\n' +
      '| 1 | Cao | Hai agent có thể cùng ghi một tệp khi tác vụ nền chưa dừng hẳn | `src/chat/view.ts:240` | Có |\n' +
      '| 2 | Vừa | Mở lịch sử có thể dẫn tới sai đoạn sau khi đổi tài khoản | `src/chat/conversation/segments/restore.ts:444` | Có |\n'))
    done('end_turn')
  },
  async 'ui-silent'({ update, done, gate }) {
    await gate('silent')
    update(reply('The delayed answer arrived.'))
    done('end_turn')
  },
  async 'own-turn'(context) {
    context.update(reply('Waiting for the tests.'))
    context.done('end_turn')
    setTimeout(() => {
      const end = startOwnTurn(context)
      setTimeout(() => end('completed'), 400)
    }, 50)
  },
  'own-turn-fail'(context) {
    context.done('end_turn')
    setTimeout(() => {
      const end = startOwnTurn(context)
      setTimeout(() => end('failed'), 300)
    }, 50)
  },
  // A turn that the CLI starts asks for a permission. The reply ends that turn.
  'own-turn-permission'(context) {
    context.done('end_turn')
    let end
    setTimeout(() => {
      end = startOwnTurn(context)
      context.send(ask(context.sessionId, 500, 'npm test'))
    }, 50)
    return { late: ({ result }) => {
      context.update(reply('Outcome: ' + result.outcome.outcome))
      end('completed')
    } }
  },
  // A background subagent asks after the turn of the user has ended.
  'background-permission'(context) {
    cli(context.send, context.sessionId, { type: 'system', subtype: 'task_started', task_id: 'bg1', task_type: 'local_agent', description: 'Review' })
    context.send(ask(context.sessionId, 501, 'npm run lint'))
    setTimeout(() => context.done('end_turn'), 100)
    return { late: ({ result }) => context.update(reply('Late outcome: ' + result.outcome.outcome)) }
  },
  'wait-steer'({ done }) {
    return { steer: () => done('end_turn') }
  },
  'ui-question'({ sessionId, send, update, done }) {
    send({ id: 600, method: 'elicitation/create', params: { sessionId, toolCallId: 'ask', mode: 'form', message: 'Please answer the following questions.', requestedSchema: { type: 'object', properties: {
      question_0: { type: 'string', title: 'Scope', description: 'Which files should I change?', oneOf: [
        { const: 'src', title: 'Only src', description: 'Leaves the tests as they are.' }, { const: 'all', title: 'Everything' }] },
      question_0_custom: { type: 'string', title: 'Other', description: 'Type your own answer (optional).' },
      question_1: { type: 'array', title: 'Checks', description: 'Which checks should run?', items: { anyOf: [{ const: 'lint', title: 'Lint' }, { const: 'types', title: 'Types' }, { const: 'unit', title: 'Unit tests' }] } }
    } } } })
    return ({ result }) => { update(reply('Answer: ' + JSON.stringify(result))); done('end_turn') }
  },
  // Two requests are open at once. The turn goes on until both have an answer.
  'permission-twice'({ sessionId, send, done }) {
    let answers = 0
    for (const id of [701, 702]) send(ask(sessionId, id, 'Request ' + id))
    return () => { if (++answers === 2) done('end_turn') }
  },
  'ui-permission-diff'({ sessionId, send, update, done }) {
    const edit = { toolCallId: 'edit-' + Date.now(), kind: 'edit', title: 'Edit sample.txt' }
    update({ sessionUpdate: 'tool_call', ...edit, status: 'pending', locations: [{ path: 'sample.txt' }],
      content: [{ type: 'diff', path: 'sample.txt', oldText: 'one\ntwo\nthree\n', newText: 'one\n2\nthree\nfour\n' }] })
    send({ ...ask(sessionId, 601, 'Edit sample.txt'), params: { ...ask(sessionId, 601, '').params, toolCall: edit } })
    return () => { update({ sessionUpdate: 'tool_call_update', toolCallId: edit.toolCallId, status: 'completed' }); done('end_turn') }
  },
  'ui-math'({ update, done }) {
    update(reply('The root is $x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$, and it costs $5 or $10 in $HOME/$USER.\n\n' +
      '$$\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}$$\n\n\\[ \\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix} \\]\n\n$$\\frac{$$'))
    done('end_turn')
  },
  // Three background commands outlive the turn, which waits for a message.
  'ui-dock'({ send, sessionId, done }) {
    const start = Date.now() / 1000 | 0
    cli(send, sessionId, { type: 'system', subtype: 'background_tasks_changed', tasks: ['math rendering', 'session management', 'chat location'].map((name, i) =>
      ({ task_id: 'dock-' + i, task_type: 'local_bash', description: 'Astra 6.3 High: ' + name, start_time: (start - 83 * (i + 1)) * 1000 })) })
    return { steer: () => {
      cli(send, sessionId, { type: 'system', subtype: 'background_tasks_changed', tasks: [] })
      done('end_turn')
    } }
  },
  // Says what came back, so that a test sees the version of the user.
  'permission-edit'({ sessionId, send, update, done }) {
    const edit = { toolCallId: 'edit-2', kind: 'edit', title: 'Edit review.txt', rawInput: { file_path: 'review.txt', old_string: 'two', new_string: '2\nmore' } }
    update({ sessionUpdate: 'tool_call', ...edit, status: 'pending', content: [{ type: 'diff', path: 'review.txt', oldText: 'two', newText: '2\nmore' }] })
    send({ ...ask(sessionId, 602, ''), params: { ...ask(sessionId, 602, '').params, toolCall: edit } })
    return ({ result }) => { update(reply('Answer: ' + JSON.stringify(result))); done('end_turn') }
  },
  // The CLI process dies during the prompt of the user and never reports that it is idle.
  'crash-in-turn'({ send, sessionId, fail }) {
    cli(send, sessionId, { type: 'system', subtype: 'session_state_changed', state: 'running' })
    cli(send, sessionId, { type: 'system', subtype: 'task_started', task_id: 'lost', task_type: 'local_agent', description: 'Lost' })
    setTimeout(() => fail({ code: -32603, message: 'process exited' }), 100)
  },
  'own-turn-crash'(context) {
    context.done('end_turn')
    setTimeout(() => { startOwnTurn(context); setTimeout(() => process.exit(1), 300) }, 50)
  },
  'own-turn-stop'(context) {
    context.done('end_turn')
    let end
    setTimeout(() => { end = startOwnTurn(context) }, 50)
    return { cancel: () => end('failed') }
  },
  'ui-response-media'({ update, done }) {
    const image = { type: 'image', mimeType: 'image/png', data: responseImage }
    update(reply('### Visual results\n\n![Local chart](sample%20chart.png) · ![Outside workspace](../outside.png) · ' +
      '![Remote image](https://example.invalid/private.png)\n\n' +
      '```mermaid\nxychart-beta\n  title "Tests per run"\n  x-axis [Mon, Tue, Wed]\n  y-axis "Tests" 0 --> 10\n  bar [3, 7, 9]\n```\n\n' +
      '```mermaid\nflowchart LR\n  Start --> Done\n```\n\n' +
      '```mermaid\nsequenceDiagram\n  Alice->>Bob: Ready?\n  Bob-->>Alice: Yes\n```\n\n' +
      '### Gantt\n\n' +
      '```mermaid\n' + ganttSource + '```\n\n' +
      '### Fallback cases\n\n' +
      '```mermaid\ngantt\n    dateFormat YYYY-MM-DD\n    tickInterval 1hour\n    Sprint :2026-12-22, 14d\n```\n\n' +
      '```mermaid\ngantt\n    dateFormat YYYY-MM-DD\n    Sprint :invalid, 2d\n```\n\n' +
      '```mermaid\nnot-a-diagram\n```\n'))
    update({ sessionUpdate: 'tool_call', toolCallId: 'image-tool', kind: 'read', title: 'Image result', status: 'in_progress',
      content: [{ type: 'content', content: image }] })
    update({ sessionUpdate: 'tool_call_update', toolCallId: 'image-tool', status: 'completed' })
    update({ sessionUpdate: 'agent_message_chunk', content: image })
    done('end_turn')
  },
  '/status'({ update, done }) { update(reply('ACP status OK')); done('end_turn') },
  '/help tools'({ update, done }) { update(reply('ACP help OK')); done('end_turn') },
  'ui-files'({ params, update, done }) {
    const [, file, image] = params.prompt
    if (file?.type !== 'resource_link' || !file.uri.endsWith('/sample.txt') ||
        image?.type !== 'image' || image.mimeType !== 'image/png') process.exit(16)
    update(reply('Tệp và ảnh đã đến.'))
    done('end_turn')
  },
  'ui-queue'({ sessionId, send, update, done }) {
    send(ask(sessionId, 51, 'Kiểm tra A'))
    send(ask(sessionId, 52, 'Kiểm tra B'))
    send(ask(sessionId, 53, 'Kiểm tra C'))
    const seen = new Set()
    return ({ id, result, error }) => {
      if (id === 51 && result?.outcome.optionId === 'choice-reject_always') {
        send({ method: '$/cancel_request', params: { requestId: 52 } })
      } else if (id === 52 && (result?.outcome.outcome === 'cancelled' || error?.code === -32800)) {
        update(reply('Đã rút B.'))
      } else if (id !== 53 || result?.outcome.optionId !== 'choice-reject_once') process.exit(17)
      seen.add(id)
      if (seen.size === 3) done('end_turn')
    }
  },
  'ui-outside': ({ update, done }) => {
    const path = join(process.cwd(), '..', 'outside.txt')
    update(reply('Outside: `' + path + '`, `' + path + '.missing`'))
    done('end_turn')
  },
  'ui-markdown'({ update, done }) {
    update(reply('<img src=x onerror=alert(1)> ![ảnh](https://example.test/image) [ẩn](command:workbench.action.quit)\n' +
      '[dòng](sample.txt#L2) [web](https://example.test/docs)\n\n```ts\nconst html = "<b>&";\n```'))
    done('end_turn')
  },
  'ui-long'({ sessionId, send, update, done }) {
    for (let i = 1; i <= 315; i++) update({ ...reply('Đã kiểm tra mục ' + i + '.'), messageId: String(i) })
    update({ sessionUpdate: 'user_message_chunk', content: text('Vì sao đồng hồ báo hết thời gian sớm?') })
    update(reply('Hàm đang làm tròn xuống. Khi chỉ còn **1 đến 59 giây**, số phút hiển thị đã về 0.'))
    update({ sessionUpdate: 'user_message_chunk', content: text('Sửa cách tính thời gian còn lại và chạy kiểm thử.') })
    update({ sessionUpdate: 'agent_thought_chunk', content: text('Kiểm tra cách làm tròn ở mốc cuối.') })
    update({ sessionUpdate: 'plan', entries: [
      { content: 'Đọc hàm đếm ngược', status: 'completed', priority: 'medium' },
      { content: 'Làm tròn lên số phút còn lại', status: 'completed', priority: 'high' },
      { content: 'Chạy kiểm thử', status: 'in_progress', priority: 'high' }
    ] })
    update({ sessionUpdate: 'tool_call', toolCallId: 'inspect', kind: 'read', status: 'completed',
      title: 'Đọc sample.txt', locations: [{ path: 'sample.txt', line: 2 }],
      content: [{ type: 'content', content: text('return Math.floor(ms / 60000)') }] })
    update(reply('Đã thay `Math.floor` bằng **Math.ceil** để 30 giây còn lại vẫn hiển thị là một phút.\n\n' +
      '```ts\nconst minutes = Math.max(0, Math.ceil(ms / 60000))\n```'))
    update({ sessionUpdate: 'tool_call', toolCallId: 'modify', kind: 'edit', title: 'Sửa hàm đếm ngược', status: 'completed',
      content: [{ type: 'diff', path: 'sample.txt', oldText: 'return Math.floor(ms / 60000)\n',
        newText: 'const minutes = Math.ceil(ms / 60000)\nreturn Math.max(0, minutes)\n' }] })
    update({ sessionUpdate: 'usage_update', used: 38000, size: 100000 })
    send(ask(sessionId, 54, 'Chạy lệnh pnpm test trong thư mục làm việc?'))
    return ({ id, result }) => {
      if (id !== 54 || result?.outcome.optionId !== 'choice-reject_once') process.exit(18)
      update(reply('Đã từ chối chạy kiểm thử.'))
      done('end_turn')
    }
  }
}
