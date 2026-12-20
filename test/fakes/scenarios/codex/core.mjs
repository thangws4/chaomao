export default {
  allow({ sessionId, update, synthetic, send, done, fixture }) {
    const request = fixture('codex-perm').find(m => m.method === 'session/request_permission')
    update(synthetic.thought)
    send({ ...request, params: { ...request.params, sessionId } })
    return ({ id, result }) => {
      if (id !== request.id || result?.outcome.optionId !== 'allow_once') process.exit(8)
      update(synthetic.diff)
      done('end_turn')
    }
  },
  'codex-retry': ({ update, synthetic, done }) => {
    update(synthetic.retry)
    done('end_turn')
  }
}
