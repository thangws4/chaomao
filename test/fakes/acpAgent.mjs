import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createInterface } from 'node:readline'

function fixture(name) {
  return readFileSync(new URL('../fixtures/chat/' + name + '.jsonl', import.meta.url), 'utf8')
    .trim().split('\n').map(line => JSON.parse(line)).filter(r => r.direction === 'agent').map(r => r.message)
}
const synthetic = JSON.parse(readFileSync(new URL('../fixtures/chat/synthetic.json', import.meta.url), 'utf8'))
const load = fixture('agy-load')
const scenarios = new Map()
for (const branch of ['claude', 'codex', 'agy', 'ui']) {
  const root = new URL('./scenarios/' + branch + '/', import.meta.url)
  for (const name of readdirSync(root).filter(f => f.endsWith('.mjs')).sort()) {
    const handlers = (await import(new URL(name, root))).default
    for (const [prompt, handler] of Object.entries(handlers)) {
      if (scenarios.has(prompt) || typeof handler !== 'function') throw Error('Invalid scenario')
      scenarios.set(prompt, handler)
    }
  }
}
const send = message => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n')
const reply = (id, result) => send({ id, result })
let sessionId, pending, safe = false, onResponse
const config = currentValue => [{ id: 'model', type: 'select', category: 'model', name: 'Model', currentValue,
  options: [{ group: 'test', name: 'Test', options: [{ value: 'small', name: 'Small' }, { value: 'large', name: 'Large' }] }] }]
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
    if (sessionId === 'fake-11') {
      send({ id, error: { code: -32603, message: 'Not eligible', data: 'private detail' } })
      continue
    }
    const restored = sessionId === 'fake-10'
    if (restored) update({ sessionUpdate: 'current_mode_update', currentModeId: 'read-only' })
    reply(id, { sessionId, modes: { currentModeId: restored ? 'read-only' : 'auto', availableModes: [
      ...(restored ? [{ id: 'read-only', name: 'Read only' }] : []),
      { id: 'default', name: 'Manual' }, { id: 'auto', name: 'Auto' }, { id: 'plan', name: 'Plan' }] }, configOptions: config('small') })
  } else if (method === 'session/set_mode') {
    safe = ['default', 'plan', 'read-only'].includes(params.modeId)
    update({ sessionUpdate: 'current_mode_update', currentModeId: params.modeId })
    reply(id, {})
  } else if (method === 'session/set_config_option') {
    if (params.configId !== 'model' || !['small', 'large'].includes(params.value)) process.exit(11)
    reply(id, { configOptions: config(params.value) })
  } else if (method === 'session/list') {
    reply(id, { sessions: [{ sessionId, cwd: process.cwd(), title: 'History' },
      { sessionId: 'fake-0', cwd: resolve('..'), title: 'Outside' }] })
  } else if (method === 'session/prompt') {
    if (!safe || params.sessionId !== sessionId || pending !== undefined) process.exit(5)
    const text = params.prompt[0].text
    pending = id
    const handler = scenarios.get(text) ?? scenarios.get('*')
    onResponse = await handler({ sessionId, id, params, update, done, send, fixture, synthetic,
      fail: error => { send({ id, error }); pending = undefined } })
  } else if (method === 'session/cancel') {
    if (pending !== undefined && params.sessionId === sessionId) done('cancelled')
  } else if (!method && pending !== undefined && onResponse) {
    await onResponse({ id, result, error })
  } else if (method && id !== undefined) send({ id, error: { code: -32601, message: 'Unknown method' } })
}
