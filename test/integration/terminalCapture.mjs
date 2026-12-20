import { writeFile } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { contexts, socket, errors, violations, evaluate, send } from './cdp.mjs'

const [, , mode, file] = process.argv
await send('Emulation.setDeviceMetricsOverride', { width: 1560, height: 900, deviceScaleFactor: 1, mobile: false })
await wait(600)
let frame
for (const context of contexts) {
  if (await evaluate('document.querySelectorAll("#bar .tab").length === 3', context)) frame = context
}
assert.ok(frame, 'Thiếu ba tab')
assert.equal(await evaluate('document.querySelectorAll("header progress").length', frame), 2)
const webgl = await evaluate('!!document.querySelector("#terminal canvas")', frame)
if (!webgl) assert.ok(await evaluate('document.querySelector(".xterm-rows").textContent.includes("Kiểm thử")', frame))
assert.ok(await evaluate('document.body.classList.contains("vscode-' + (mode === 'contrast' ? 'high-contrast' : mode) + '")', frame))
await evaluate(`[...document.querySelectorAll('.notifications-toasts button,.notifications-toasts .monaco-button')]
  .find(item => item.textContent.trim() === 'Cancel')?.click()`)
await wait(400)
assert.equal(await evaluate('!!document.querySelector(".notifications-toasts .notification-toast")?.offsetHeight'), false)
const image = await send('Page.captureScreenshot', { format: 'png' })
await writeFile(file, Buffer.from(image.data, 'base64'))
console.log(mode + ' · ' + (webgl ? 'WebGL' : 'DOM') + ' · CSP violations=' + violations + ' · webview errors=' + errors)
assert.equal(violations + errors, 0)
socket.close()
