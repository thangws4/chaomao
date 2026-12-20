import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'

const [, , mode, file] = process.argv
const port = (await readFile(join(process.env.HOME, 'data/DevToolsActivePort'), 'utf8')).split('\n')[0]
const targets = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()
const page = targets.find(t => t.type === 'page' && t.url.includes('workbench'))
assert.ok(page, 'Thiếu Workbench')
const socket = new WebSocket(page.webSocketDebuggerUrl)
const calls = new Map()
const contexts = []
let sequence = 0
let violations = 0
let errors = 0
function send(method, params = {}, sessionId) {
  return new Promise((resolve, reject) => {
    const id = ++sequence
    calls.set(id, { resolve, reject })
    socket.send(JSON.stringify({ id, method, params, sessionId }))
  })
}
socket.addEventListener('message', event => {
  const { method, params, sessionId, id, result, error } = JSON.parse(event.data)
  if (id) {
    const call = calls.get(id)
    if (error) call.reject(new Error(error.message))
    else call.resolve(result)
    calls.delete(id)
  }
  if (method === 'Target.attachedToTarget') void enable(params.sessionId)
  if (method === 'Runtime.executionContextCreated' && params.context.auxData?.isDefault) {
    contexts.push({ sessionId, id: params.context.id })
  }
  if (method === 'Log.entryAdded' && /content security policy|violates.*directive|refused to (load|execute|apply)/i.test(params.entry.text)) violations++
  if (sessionId && (method === 'Runtime.exceptionThrown' ||
    (method === 'Runtime.consoleAPICalled' && params.type === 'error') ||
    (method === 'Log.entryAdded' && params.entry.level === 'error'))) errors++
})
async function enable(sessionId) {
  await send('Log.enable', {}, sessionId)
  await send('Runtime.enable', {}, sessionId)
  await send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }, sessionId)
}
await new Promise(resolve => socket.addEventListener('open', resolve))
await enable()
await wait(600)
async function evaluate(expression, context = {}) {
  const result = await send('Runtime.evaluate', { expression, contextId: context.id, returnByValue: true }, context.sessionId)
  return result.result.value
}
let frame
for (const context of contexts) {
  if (await evaluate('document.querySelectorAll("article[role=listitem]").length', context) === 4) frame = context
}
assert.ok(frame, 'Không thấy webview tài khoản')
const bars = await evaluate('document.querySelectorAll("progress").length', frame)
assert.equal(bars, 5)
assert.ok(await evaluate('document.body.classList.contains("vscode-' + (mode === 'contrast' ? 'high-contrast' : mode) + '")', frame))
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1050, deviceScaleFactor: 1, mobile: false })
await wait(500)
const image = await send('Page.captureScreenshot', { format: 'png' })
await writeFile(file, Buffer.from(image.data, 'base64'))
if (mode === 'contrast') {
  await evaluate(`document.querySelector('.claude').closest('button').dispatchEvent(new KeyboardEvent("keydown", {key:"ArrowDown", altKey:true, bubbles:true}))`, frame)
}
console.log(mode + ' · DevTools Log/Runtime · CSP violations=' + violations + ' · webview errors=' + errors)
assert.equal(violations + errors, 0)
socket.close()
