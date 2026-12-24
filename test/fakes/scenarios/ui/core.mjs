import { join } from 'node:path'
import { execFileSync } from 'node:child_process'

export default {
  error: ({ fail, synthetic }) => fail(synthetic.quota),
  auth: ({ fail, synthetic }) => fail(synthetic.login),
  mode: ({ update, synthetic }) => { update(synthetic.mode) },
  wait: ({ update, synthetic }) => { update(synthetic.thought) },
  read({ send, update, sessionId, done }) {
    send({ id: 0, method: 'fs/read_text_file', params: { sessionId, path: join(process.cwd(), 'sample.txt'), line: 2, limit: 1 } })
    return ({ id, error }) => {
      if (error?.code !== -32601) process.exit(7)
      if (id === 0) return send({ id: 2, method: 'terminal/create', params: { sessionId, command: 'unused' } })
      if (id !== 2) process.exit(9)
      update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'sample.txt:2' } })
      done('end_turn')
    }
  },
  'ui-env': ({ done }) => {
    execFileSync(process.execPath, ['-e',
      "require('node:fs').writeFileSync('child-names.json', JSON.stringify(Object.keys(process.env)))"])
    done('end_turn')
  },
  'ui-header': ({ update, done }) => {
    update({ sessionUpdate: 'usage_update', used: 25, size: 100 })
    update({ sessionUpdate: 'available_commands_update', availableCommands: [
      { name: 'help', description: 'Help', _meta: { hidden: true } }] })
    done('end_turn')
  },
  'ui-attachments': ({ params, done }) => {
    const [, file, image] = params.prompt
    if (file?.type !== 'resource_link' || !file.uri.endsWith('/sample.txt#L1-L2') ||
        image?.type !== 'image' || image.mimeType !== 'image/png') process.exit(12)
    done('end_turn')
  },
  'ui-exit': () => {
    process.stderr.write('out of tea\n', () => process.exit(13))
  }
}
