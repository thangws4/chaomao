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
