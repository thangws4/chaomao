import { writeFile } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { contexts, socket, errors, violations, evaluate, send } from './cdp.mjs'

const [, , mode, file] = process.argv
let frame
for (const context of contexts) {
  if (await evaluate('document.querySelectorAll("article[role=listitem]").length', context) === 4) frame = context
}
assert.ok(frame, 'Không thấy webview tài khoản')
const bars = await evaluate('document.querySelectorAll("progress").length', frame)
assert.equal(bars, 5)
assert.deepEqual(await evaluate('[...document.querySelectorAll("section [role=list]")].map(g => g.ariaLabel)', frame),
  ['Claude', 'Codex', 'Antigravity'])
assert.ok(await evaluate('document.querySelector("article").textContent.includes("5n 03g")', frame))
assert.ok(await evaluate('document.querySelector(".stale").textContent.includes("3 ngày trước")', frame))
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
