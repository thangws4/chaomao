export default {
  'Tách việc'({ server, sessionId, send, done }) {
    if (!server) process.exit(30)
    let team
    const account = (provider, current) => team.accounts.find(a => a.provider === provider && a.current === current).account
    const requests = [
      ['tools/list'],
      ['tools/call', { name: 'list_agents', arguments: {} }],
      ['tools/call', { title: 'Rà soát giao diện', task: 'permission' }, 'wrong-session'],
      ['tools/call', { title: 'Không hợp lệ', task: 'wait', account: 'other' }],
      ['tools/call', () => ({ title: 'Rà soát giao diện', task: 'Kiểm tra bố cục ở màn hình hẹp.', account: account('claude', false), model: 'Large', effort: 'high' })],
      ['tools/call', { title: 'Kiểm tra quyền', task: 'permission' }],
      ['tools/call', () => ({ title: 'Đọc kết quả', task: 'wait', account: account('codex', true), model: 'small', effort: 'High' })]
    ]
    let n = 0
    const next = () => {
      const [method, value, session] = requests[n]
      const args = typeof value === 'function' ? value() : value
      send({ id: n + 100, method: 'mcp/message', params: {
        method, serverId: server.serverId, sessionId: session ?? sessionId, requestId: 'req-' + n,
        params: { _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28',
          'io.modelcontextprotocol/clientCapabilities': {} }, ...(args && (args.name ? args : { name: 'propose_task', arguments: args })) }
      } })
    }
    next()
    return ({ result, error }) => {
      if (n === 0 && result?.result?.tools?.[0]?.name !== 'propose_task') process.exit(31)
      if (n === 1) {
        team = JSON.parse(result.result.content[0].text)
        if (!team.accounts.some(a => a.shell?.startsWith('CODEX_HOME=')) || !team.providers.codex.models.some(m => m.name === 'Large')) process.exit(35)
      }
      if (n === 2 && error?.code !== -32602) process.exit(32)
      if (n === 3 && !result?.result?.isError) process.exit(33)
      if (n > 3 && !result?.result?.content?.[0]?.text.startsWith(n === 6 ? 'Started' : 'Pending')) process.exit(34)
      if (++n < requests.length) next()
      else done('end_turn')
    }
  },
  'Tạm chờ': ({ fail }) => fail({ code: 429, message: 'temporary rate limit' }),
  'Kiểm tra hạn mức': ({ fail }) => fail({ code: -32003, message: 'private detail' }),
  'Đọc nhật ký': ({ update, done }) => {
    update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Đã kiểm tra nhật ký.' } })
    done('end_turn')
  }
}
