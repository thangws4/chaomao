import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'

function fixture(name) {
  return readFileSync(new URL('../fixtures/chat/' + name + '.jsonl', import.meta.url), 'utf8')
    .trim().split('\n').map(line => JSON.parse(line)).filter(r => r.direction === 'agent').map(r => r.message)
}
const synthetic = JSON.parse(readFileSync(new URL('../fixtures/chat/synthetic.json', import.meta.url), 'utf8'))
const codex = fixture('codex-perm').find(m => m.method === 'session/request_permission')
const perm = fixture('agy-perm')
const load = fixture('agy-load')
const chunks = fixture('codex-main').filter(m => m.params?.update?.sessionUpdate === 'agent_message_chunk').slice(0, 2)
const request = perm.find(m => m.method === 'session/request_permission')
const updates = perm.filter(m => m.params?.update?.sessionUpdate?.startsWith('tool_call'))
const send = message => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n')
const reply = (id, result) => send({ id, result })
let sessionId, pending, scenario, safe = false
const update = update => send({ method: 'session/update', params: { sessionId, update } })
const done = stopReason => { reply(pending, { stopReason }); pending = undefined }

for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, params, result, error } = JSON.parse(line)
  if (method === 'initialize') {
    if (Object.keys(params.clientCapabilities).length) process.exit(2)
    reply(id, load[0].result)
    send(synthetic.auth)
    send(synthetic.legacy)
    send({ method: '/outside/private-path', params: {} })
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
    scenario = text
    if (text === 'error' || text === 'auth') {
      send({ id, error: text === 'auth' ? synthetic.login : synthetic.quota })
      continue
    }
    pending = id
    update(synthetic.thought)
    if (text === 'signed-out') {
      send({ method: 'auth/status_update', params: { state: 'unauthenticated' } })
      continue
    }
    if (text === 'mode') {
      update(synthetic.mode)
      continue
    }
    if (text === 'allow') {
      send({ ...codex, params: { ...codex.params, sessionId } })
      continue
    }
    if (text === 'extensions') {
      update(synthetic.steps)
      update(synthetic.retry)
      done('end_turn')
      continue
    }
    if (text === 'wait') continue
    if (text === 'read') {
      send({ id: 0, method: 'fs/read_text_file', params: { sessionId, path: join(process.cwd(), 'sample.txt'), line: 2, limit: 1 } })
      continue
    }
    update(synthetic.plan)
    for (const m of chunks) update(m.params.update)
    if (text === 'permission' || text === 'withdraw') {
      update(updates[0].params.update)
      send({ ...request, params: { ...request.params, sessionId } })
      if (text === 'withdraw') setTimeout(() => send({ method: '$/cancel_request', params: { requestId: request.id } }), 150)
    } else done('end_turn')
  } else if (method === 'session/cancel') {
    if (pending !== undefined && params.sessionId === sessionId) done('cancelled')
  } else if (!method && id === 0 && pending !== undefined && scenario === 'allow') {
    if (result?.outcome.optionId !== 'allow_once') process.exit(8)
    update(synthetic.diff)
    done('end_turn')
  } else if (!method && id === 0 && pending !== undefined) {
    if (error?.code !== -32601) process.exit(7)
    send({ id: 2, method: 'terminal/create', params: { sessionId, command: 'unused' } })
  } else if (!method && id === 2 && pending !== undefined) {
    if (error?.code !== -32601) process.exit(9)
    update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'sample.txt:2' } })
    done('end_turn')
  } else if (!method && id === request.id && pending !== undefined) {
    if (scenario === 'withdraw') {
      if (result?.outcome.outcome !== 'cancelled' && error?.code !== -32800) process.exit(10)
      done('end_turn')
      continue
    }
    if (result?.outcome.outcome === 'cancelled') continue
    if (result?.outcome.optionId !== request.params.options.find(o => o.kind === 'reject_once').optionId) process.exit(6)
    update(updates.at(-1).params.update)
    done('end_turn')
  } else if (method && id !== undefined) send({ id, error: { code: -32601, message: 'Unknown method' } })
}
