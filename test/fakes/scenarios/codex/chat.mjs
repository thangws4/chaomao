function approval(optionId) {
  return ({ fixture, sessionId, send, update, done }) => {
    const messages = fixture('codex-perm')
    const request = messages.find(m => m.method === 'session/request_permission')
    const tool = messages.find(m => m.params?.update?.sessionUpdate === 'tool_call')
    update(tool.params.update)
    send({ ...request, params: { ...request.params, sessionId } })
    return ({ id, result }) => {
      if (id !== request.id || result?.outcome.outcome !== 'selected' || result.outcome.optionId !== optionId) process.exit(14)
      if (optionId === 'cancel') {
        update(messages.find(m => m.params?.update?.sessionUpdate === 'tool_call_update').params.update)
        done('cancelled')
      } else {
        update({ sessionUpdate: 'tool_call_update', toolCallId: tool.params.update.toolCallId, status: 'completed' })
        done('end_turn')
      }
    }
  }
}

export default {
  'codex-reject': approval('cancel'),
  'codex-amend': approval('accept_execpolicy_amendment'),
  'codex-once': approval('allow_once'),
  'codex-main'({ fixture, send, update, done }) {
    for (const m of fixture('codex-main')) {
      if (m.method === 'quota/status_update') send(m)
      if (m.method === 'session/update') update(m.params.update)
      if (m.result?.stopReason) break
    }
    done('end_turn')
  },
  'codex-steps'({ synthetic, update, done }) {
    update(synthetic.plan)
    update({ ...synthetic.steps, rawInput: { steps: [{ step: 'Check', status: 'inProgress' }] } })
    update({ sessionUpdate: 'tool_call_update', toolCallId: 'steps', rawInput: synthetic.steps.rawInput })
    update({ sessionUpdate: 'tool_call_update', toolCallId: 'steps', status: 'completed' })
    done('end_turn')
  },
  'codex-unsafe'({ fixture, update }) {
    const result = fixture('codex-main').find(m => m.result?.modes).result
    update({ sessionUpdate: 'config_option_update', configOptions: result.configOptions })
  },
  'codex-limit': ({ fail }) => fail({ code: -32003, message: 'private detail' }),
  'codex-expired': ({ send }) => send({ method: '_auth/status_update', params: { state: 'unauthenticated' } })
}
