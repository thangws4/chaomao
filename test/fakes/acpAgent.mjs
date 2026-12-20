import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'

function fixture(name) {
  return readFileSync(new URL('../fixtures/chat/' + name + '.jsonl', import.meta.url), 'utf8')
    .trim().split('\n').map(line => JSON.parse(line)).filter(r => r.direction === 'agent').map(r => r.message)
}
const perm = fixture('agy-perm')
const load = fixture('agy-load')
const chunks = fixture('codex-main').filter(m => m.params?.update?.sessionUpdate === 'agent_message_chunk').slice(0, 2)
const request = perm.find(m => m.method === 'session/request_permission')
const updates = perm.filter(m => m.params?.update?.sessionUpdate?.startsWith('tool_call'))
const send = message => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n')
const reply = (id, result) => send({ id, result })
let sessionId, pending, safe = false
const update = update => send({ method: 'session/update', params: { sessionId, update } })
const done = stopReason => { reply(pending, { stopReason }); pending = undefined }

for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, params, result } = JSON.parse(line)
  if (method === 'initialize') {
    if (!params.clientCapabilities.terminal || !params.clientCapabilities.fs.writeTextFile) process.exit(2)
    reply(id, load[0].result)
  } else if (method === 'session/new' || method === 'session/load') {
    if (resolve(params.cwd) !== resolve(process.cwd())) process.exit(3)
    if (method === 'session/load') {
      if (!/^fake-\d+$/.test(params.sessionId)) process.exit(4)
      sessionId = params.sessionId
      for (const m of load) if (m.method === 'session/update') update(m.params.update)
    } else sessionId = 'fake-' + process.pid
    reply(id, { sessionId, modes: { currentModeId: 'auto', availableModes: [
      { id: 'default', name: 'Manual' }, { id: 'auto', name: 'Auto' }] }, configOptions: [] })
  } else if (method === 'session/set_mode') {
    safe = params.modeId === 'default'
    reply(id, {})
  } else if (method === 'session/prompt') {
    if (!safe || params.sessionId !== sessionId || pending !== undefined) process.exit(5)
    const text = params.prompt[0].text
    if (text === 'error') {
      send({ id, error: { code: -32000, message: 'quota exceeded (private detail)' } })
      continue
    }
    pending = id
    update({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'Thinking' } })
    if (text === 'wait') continue
    if (text === 'read') {
      send({ id: 0, method: 'fs/read_text_file', params: { sessionId, path: join(process.cwd(), 'sample.txt'), line: 2, limit: 1 } })
      continue
    }
    update({ sessionUpdate: 'plan', entries: [{ content: 'Check', priority: 'high', status: 'pending' }] })
    for (const m of chunks) update(m.params.update)
    if (text === 'permission') {
      update(updates[0].params.update)
      send({ ...request, params: { ...request.params, sessionId } })
    } else done('end_turn')
  } else if (method === 'session/cancel') {
    if (pending !== undefined && params.sessionId === sessionId) done('cancelled')
  } else if (!method && id === 0 && pending !== undefined) {
    if (result?.content !== 'second') process.exit(7)
    update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'sample.txt:2' } })
    done('end_turn')
  } else if (!method && id === request.id && pending !== undefined) {
    if (result?.outcome.outcome === 'cancelled') continue
    if (result?.outcome.optionId !== request.params.options.find(o => o.kind === 'reject_once').optionId) process.exit(6)
    update(updates.at(-1).params.update)
    done('end_turn')
  } else if (method && id !== undefined) send({ id, error: { code: -32601, message: 'Unknown method' } })
}
