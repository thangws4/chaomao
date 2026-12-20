function permission({ fixture, sessionId, params, update, send, done, synthetic }) {
  const perm = fixture('agy-perm')
  const request = perm.find(m => m.method === 'session/request_permission')
  const updates = perm.filter(m => m.params?.update?.sessionUpdate?.startsWith('tool_call'))
  const withdraw = params.prompt[0].text === 'withdraw'
  stream({ fixture, update, synthetic })
  update(updates[0].params.update)
  send({ ...request, params: { ...request.params, sessionId } })
  if (withdraw) setTimeout(() => send({ method: '$/cancel_request', params: { requestId: request.id } }), 150)
  return ({ id, result, error }) => {
    if (id !== request.id) process.exit(14)
    if (withdraw) {
      if (result?.outcome.outcome !== 'cancelled' && error?.code !== -32800) process.exit(10)
    } else {
      if (result?.outcome.outcome === 'cancelled') return
      if (result?.outcome.optionId !== request.params.options.find(o => o.kind === 'reject_once').optionId) process.exit(6)
      update(updates.at(-1).params.update)
    }
    done('end_turn')
  }
}

function stream({ fixture, update, synthetic }) {
  update(synthetic.thought)
  update(synthetic.plan)
  const chunks = fixture('codex-main').filter(m => m.params?.update?.sessionUpdate === 'agent_message_chunk').slice(0, 2)
  for (const m of chunks) update(m.params.update)
}

export default {
  '*': ctx => { stream(ctx); ctx.done('end_turn') },
  permission, withdraw: permission,
  'agy-steps': ({ update, synthetic, done }) => {
    update(synthetic.steps)
    update({ sessionUpdate: 'tool_call_update', toolCallId: 'steps', status: 'completed' })
    done('end_turn')
  }
}
