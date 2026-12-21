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

export default {
  'claude-enter': mode('EnterPlanMode', ['allow-once', 'reject'], 'plan'),
  'claude-exit': mode('ExitPlanMode', ['exit-plan-auto', 'exit-plan-bypass', 'exit-plan-accept-edits',
    'exit-plan-default', 'reject'], 'default'),
  'claude-mismatch': mode('EnterPlanMode', ['allow-once', 'reject'], 'auto'),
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
