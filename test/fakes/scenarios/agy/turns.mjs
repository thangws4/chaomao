import { readFileSync } from 'node:fs'

const failure = name => readFileSync(new URL('../../../fixtures/agy-usage-' + name + '.txt', import.meta.url), 'utf8')

export default {
  'agy-switch'({ sessionId, send, update, done }) {
    send({ id: 0, method: 'session/request_permission', params: { sessionId,
      toolCall: { title: 'Mode', kind: 'switch_mode', toolCallId: 'mode', rawInput: { mode: 'plan' } },
      options: [{ optionId: 'accept-edits', name: 'Edit', kind: 'allow_once' },
        { optionId: 'allow', name: 'Plan', kind: 'allow_once' }, { optionId: 'deny', name: 'Deny', kind: 'reject_once' }] } })
    return ({ result }) => {
      if (result?.outcome?.optionId !== 'allow') process.exit(22)
      update({ sessionUpdate: 'config_option_update', configOptions: [
        { id: 'mode', type: 'select', category: 'mode', name: 'Mode', currentValue: 'plan',
          options: [{ value: 'default', name: 'Default' }, { value: 'plan', name: 'Plan' }] }
      ] })
      done('end_turn')
    }
  },
  'agy-replay'({ fixture, update, done }) {
    const main = fixture('agy-main')
    for (const message of main) if (message.params?.update) update(message.params.update)
    done(main.at(-1).result.stopReason)
  },
  'agy-access'({ fixture, fail }) {
    fail(fixture('agy-file').at(-1).error)
  },
  'agy-eligibility'({ fail }) {
    fail({ code: -32603, message: 'Internal error', data: { message: failure('not-eligible') } })
  },
  'agy-notice'({ update, done }) {
    update({ sessionUpdate: 'notice', severity: 'error', title: 'Eligibility check failed',
      description: failure('not-eligible') })
    done('end_turn')
  },
  'agy-sign-in'({ fail }) {
    fail({ code: -32603, message: failure('not-signed-in') })
  },
  'agy-legacy'({ send }) {
    send({ method: '_auth/status_update', params: { state: 'unauthenticated', detail: 'private detail' } })
  },
  'agy-plan'({ update, done }) {
    // Synthetic split update_steps and child announcements. Only the
    // parent session sends ACP updates, including the final state patch.
    const toolCallId = 'plan-call'
    update({ sessionUpdate: 'tool_call', toolCallId, title: 'Steps', name: 'update_steps' })
    const steps = (...steps) => update({ sessionUpdate: 'tool_call_update', toolCallId, rawInput: { steps } })
    steps({ title: 'Check', status: 'in_progress' })
    steps({ title: 'Check', status: 'done' }, { title: 'Lint', status: 'skipped' },
      { title: 'Build', status: 'failed' }, { title: 'Test', status: 'in_progress' })
    steps({ title: null })
    update({ sessionUpdate: 'tool_call_update', toolCallId, status: 'completed' })
    const child = { sessionUpdate: 'subagent_update', sessionId: 'private-child' }
    update({ ...child, title: 'Reviewer', description: 'Review tests', state: { state: 'running' } })
    update({ ...child, state: { state: 'idle', stopReason: 'end_turn' } })
    done('end_turn')
  },
  'agy-launch'({ update, done }) {
    const toolCallId = 'start-child'
    update({ sessionUpdate: 'tool_call', toolCallId, title: 'Launch', name: 'invoke_subagent',
      rawInput: { Role: 'Reviewer', Prompt: 'private detail' } })
    update({ sessionUpdate: 'tool_call_update', toolCallId, name: 'invoke_subagent', status: 'completed' })
    done('end_turn')
  }
}
