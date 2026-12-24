import { appendFileSync, existsSync, readdirSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import { resolve } from 'node:path'
import { createInterface } from 'node:readline'

function running(pid) {
  try { return process.kill(pid, 0) } catch { return false }
}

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
const routing = process.env.FAKE_ROUTING
const pastId = process.env.FAKE_HISTORY
let pastTitle = 'Earlier'
const provider = process.env.FAKE_SETTINGS ??
  (process.env.CODEX_PATH ? 'codex' : process.env.CLAUDE_CODE_EXECUTABLE ? 'claude' : 'antigravity')
const mcp = routing && provider !== 'antigravity'
const steerable = provider !== 'antigravity' || process.env.READER_CAPTURE
const advertised = routing || process.env.FAKE_SETTINGS || process.env.READER_CAPTURE
  ? fixture((provider === 'antigravity' ? 'agy' : provider) + '-main').find(m => m.result?.configOptions).result.configOptions
  : []
const effort = advertised.find(o => o.category === 'thought_level')
const permission = process.env.READER_CAPTURE ? undefined : advertised.find(o => o.category === 'mode')
const startup = process.env.FAKE_STARTUP
if (permission && startup === 'missing') {
  permission.options = permission.options.filter(o => !['auto', 'agent'].includes(o.value))
  permission.currentValue = 'default'
}
const models = [{ value: 'small', name: 'Small' }, { value: 'large', name: 'Large' }]
if (permission && provider === 'claude') models.push({ value: 'compatible', name: 'Auto-compatible' })
let model = 'small', level = effort?.currentValue, mode = permission?.currentValue
let server, notices, suggests, compacts, cursors, prompts = 0
let sessionId, pending, safe = false, onResponse
const config = () => [{ id: 'model', type: 'select', category: 'model', name: 'Model', currentValue: model,
  options: [{ group: 'test', name: 'Test', options: models }] },
...(permission ? [{ ...permission, currentValue: mode }] : []),
...(effort && model !== 'large' ? [{ ...effort, currentValue: level }] : [])]
const update = update => send({ method: 'session/update', params: { sessionId, update } })
const done = stopReason => { reply(pending, { stopReason }); pending = undefined }

// The reader test controls the startup and chunk boundaries in its temporary HOME.
async function gate(name) {
  if (!process.env.READER_CAPTURE) return
  const marker = resolve(process.env.HOME, 'hold-' + name)
  for (let i = 0; i < 400 && existsSync(marker); i++) await wait(25)
}

for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, params, result, error } = JSON.parse(line)
  if (method === 'initialize') {
    const client = params.clientCapabilities
    notices = client.session?.notices != null
    suggests = client.session?.promptSuggestions != null
    compacts = client.session?.compaction != null
    if (Object.keys(client).some(key => key !== 'session' && key !== 'elicitation') ||
      (client.session && Object.keys(client.session).some(key => !['notices', 'compaction', 'promptSuggestions', 'cursors'].includes(key)))) process.exit(2)
    cursors = client.session?.cursors != null
    if (cursors || provider === 'antigravity') load[0].result.agentCapabilities.sessionCapabilities = { ...load[0].result.agentCapabilities.sessionCapabilities, fork: {} }
    if (pastId) Object.assign(load[0].result.agentCapabilities.sessionCapabilities, { title: {}, delete: {} })
    if (mcp) load[0].result.agentCapabilities.mcpCapabilities.acp = true
    if (steerable) load[0].result._meta = { ...load[0].result._meta, steering: { supported: true } }
    reply(id, load[0].result)
    send(synthetic.auth)
    send(synthetic.legacy)
    send({ method: '/outside/private-path', params: {} })
  } else if (method === 'session/new' || method === 'session/load') {
    // Codex lets one process write to a conversation.
    const lock = process.env.FAKE_LOCK && params.sessionId && resolve(process.env.FAKE_LOCK, params.sessionId)
    if (lock && existsSync(lock) && running(Number(readFileSync(lock, 'utf8')))) {
      send({ id, error: { code: -32600, message: 'already has an active writer' } })
      continue
    }
    await gate('startup')
    if (process.env.FAKE_META) appendFileSync(process.env.FAKE_META, JSON.stringify([method, params.sessionId, params._meta]) + '\n')
    server = params.mcpServers[0]
    if (server && (!mcp || server.type !== 'acp')) process.exit(25)
    if (routing) appendFileSync(routing, JSON.stringify({ method, provider, load: params.sessionId, tools: !!server,
      claude: process.env.CLAUDE_CONFIG_DIR, codex: process.env.CODEX_HOME }) + '\n')
    if (realpathSync(params.cwd) !== realpathSync(process.cwd())) process.exit(3)
    if (method === 'session/load') {
      if (!/^fake-\d+$/.test(params.sessionId)) process.exit(4)
      sessionId = params.sessionId
      if (permission) mode = process.env.FAKE_RESUMED ?? mode
      if (sessionId === 'fake-902') {
        send({ id, error: { code: -32000, message: 'Authentication required' } })
        continue
      }
      if (sessionId !== 'fake-901' && sessionId !== 'fake-903') {
        for (const m of load) if (m.method === 'session/update') update(m.params.update)
        // Like the adapter: a client without the compaction contract gets the summary as a message of the user.
        if (process.env.FAKE_COMPACTED) update(compacts
          ? { sessionUpdate: 'compaction_update', compactionId: 'summary', status: 'completed', summary: [{ type: 'text', text: 'Earlier work' }] }
          : { sessionUpdate: 'user_message_chunk', messageId: 'summary', content: { type: 'text', text: 'This session is being continued. Earlier work' } })
      }
      if (['fake-901', 'fake-903', 'fake-904'].includes(sessionId)) {
        send({ id, error: { code: -32002, message: 'Resource not found',
          data: sessionId === 'fake-903' ? { uri: 'file:///missing' } : { sessionId } } })
        continue
      }
    } else sessionId = 'fake-' + process.pid
    if (sessionId === 'fake-11') {
      send({ id, error: { code: -32603, message: 'Not eligible', data: 'private detail' } })
      continue
    }
    const restored = sessionId === 'fake-10'
    if (restored) update({ sessionUpdate: 'current_mode_update', currentModeId: 'read-only' })
    const legacy = { currentModeId: restored ? 'read-only' : 'auto', availableModes: [
      ...(restored ? [{ id: 'read-only', name: 'Read only' }] : []),
      { id: 'default', name: 'Manual' }, { id: 'auto', name: 'Auto' }, { id: 'plan', name: 'Plan' }] }
    if (process.env.FAKE_LOCK) {
      const file = resolve(process.env.FAKE_LOCK, sessionId)
      writeFileSync(file, String(process.pid))
      process.on('exit', () => { try { unlinkSync(file) } catch { /* another process has it */ } })
    }
    reply(id, { sessionId, modes: permission ? undefined : legacy, configOptions: config() })
  } else if (method === 'session/fork') {
    params.cursorId ??= params._meta?.jetbrains?.air?.fork?.messageId
    if (provider === 'antigravity' ? !params.cursorId : !cursors || !params.cursorId.startsWith('before:')) process.exit(7)
    if (routing) appendFileSync(routing, JSON.stringify({ provider, method, cursor: params.cursorId, sessionId: params.sessionId }) + '\n')
    if (params.cursorId === 'before:gone') send({ id, error: { code: -32602, message: 'no cursor' } })
    else reply(id, { sessionId: 'fake-' + process.pid })
  } else if (method === 'session/set_mode') {
    if (process.env.FAKE_NO_ANSWER && pending !== undefined) continue
    mode = params.modeId
    if (process.env.FAKE_MODE_LOG) appendFileSync(process.env.FAKE_MODE_LOG, mode + '\n')
    if (startup === 'reject-all' || (startup === 'reject' && ['auto', 'agent'].includes(mode))) {
      send({ id, error: { code: -32602, message: 'Mode unavailable' } })
      continue
    }
    if (startup === 'fallback' && mode === 'auto') mode = 'acceptEdits'
    if (startup === 'unexpected' && mode === 'auto') mode = 'bypassPermissions'
    safe = ['default', 'plan', 'read-only'].includes(mode) || permission?.options.some(o => o.value === mode)
    update({ sessionUpdate: 'current_mode_update', currentModeId: mode })
    reply(id, {})
  } else if (method === 'session/set_config_option') {
    if (params.configId === 'model' && models.some(o => o.value === params.value)) {
      model = params.value
      if (provider === 'claude' && model === 'large' && mode === 'auto') {
        mode = process.env.FAKE_AUTO_FALLBACK ?? 'acceptEdits'
        update({ sessionUpdate: 'current_mode_update', currentModeId: mode })
        if (mode === 'acceptEdits') {
          const title = 'Auto mode unavailable'
          const description = 'The selected model does not support Auto mode; using Accept edits instead.'
          if (notices) {
            update({ sessionUpdate: 'notice', severity: 'warning', title, description })
            update({ sessionUpdate: 'notice', severity: 'info', title: 'Model settings refreshed' })
          } else update({ sessionUpdate: 'agent_message_chunk',
            content: { type: 'text', text: `\n\n> **${title}:** ${description}\n\n` } })
        }
        update({ sessionUpdate: 'config_option_update', configOptions: config() })
      }
    } else if (effort && model !== 'large' && params.configId === effort.id && effort.options.some(o => o.value === params.value)) {
      if (params.value === 'medium') {
        send({ id, error: { code: -32602, message: 'Effort was withdrawn by the provider' } })
        continue
      }
      level = params.value
    } else process.exit(11)
    reply(id, { configOptions: config() })
  } else if (method === 'session/set_title' || method === 'session/delete') {
    if (!pastId || params.sessionId !== pastId || !pastTitle) {
      send({ id, error: { code: -32002, message: 'Session not found' } })
      continue
    }
    pastTitle = method === 'session/delete' ? '' : params.title
    reply(id, pastTitle ? { title: pastTitle } : {})
  } else if (method === 'session/list') {
    const past = process.env.READER_CAPTURE ? [
      ['Fix the countdown and check edge cases', 0], ['Review the release package', 0], ['Update account sidebar spacing', 1],
      ['Please carry out this task from the coordinator by following the brief below, then report the results', 1],
      ['Render Gantt charts', 4], ['Restore sessions after reload', 40]
    ].map(([title, days], i) => ({ sessionId: 'fake-90' + (5 + i), cwd: process.cwd(), title,
      updatedAt: new Date(new Date().setHours(0, i, 0, 0) - days * 864e5).toISOString() })) : []
    if (pastId && pastTitle && pastId !== sessionId) past.push({ sessionId: pastId, cwd: process.cwd(), title: pastTitle })
    reply(id, { sessions: [{ sessionId, cwd: process.cwd(), title: 'History' }, ...past,
      { sessionId: 'fake-0', cwd: resolve('..'), title: 'Outside' }] })
  } else if (method === 'session/prompt') {
    if (!safe || params.sessionId !== sessionId || pending !== undefined) process.exit(5)
    const text = params.prompt[0].text
    if (routing) appendFileSync(routing, JSON.stringify({ provider, method, text, sessionId, mode, tools: !!server }) + '\n')
    pending = id
    if (cursors) {
      const uuid = '00000000-0000-4000-8000-' + String(++prompts).padStart(12, '0')
      if (provider === 'claude') send({ method: '_claude/sdkMessage', params: { sessionId, message: { type: 'command_lifecycle', state: 'queued', command_uuid: uuid } } })
      // The CLI has no place before its first message.
      if (prompts > 1) update({ sessionUpdate: 'cursor_update', cursorId: 'before:' + uuid, capabilities: { fork: {} }, anchor: { type: 'agent_message', messageId: 'last', position: 'after' } })
    }
    // A message can name files before the name of its scenario.
    const handler = scenarios.get(text.replace(/^(?:@\S+ )+/, '')) ?? scenarios.get('*')
    onResponse = await handler({ server, suggests, sessionId, id, params, update, done, send, fixture, synthetic, gate,
      fail: error => { send({ id, error }); pending = undefined } })
  } else if (method === '_session/steering') {
    if (!steerable || params._meta?.steering?.idleBehavior !== 'promptRequired') process.exit(6)
    const text = params.prompt[0].text
    if (text === 'slow-refuse') { setTimeout(() => reply(id, { outcome: 'promptRequired', reason: 'noRunningTurn' }), 300); continue }
    if (pending === undefined || text === 'refuse-steer') { reply(id, { outcome: 'promptRequired', reason: 'noRunningTurn' }); continue }
    reply(id, { outcome: 'injected' })
    update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Steered: ' + text } })
    onResponse?.steer?.(text)
  } else if (method === 'session/cancel') {
    if (params.sessionId === sessionId) {
      if (pending !== undefined) done('cancelled')
      else onResponse?.cancel?.()
    }
  } else if (!method && onResponse && (pending !== undefined || onResponse.late)) {
    await (onResponse.late ?? onResponse)({ id, result, error })
  } else if (method && id !== undefined) send({ id, error: { code: -32601, message: 'Unknown method' } })
}
