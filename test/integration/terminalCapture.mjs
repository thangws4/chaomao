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
const [selected, inactive] = await evaluate(`[true,false].map(active => {
  const tab = document.querySelector('[role=tab][aria-selected="' + active + '"]').closest('.tab')
  const style = getComputedStyle(tab)
  return style.borderBottomWidth === '2px' && style.borderBottomColor
})`, frame)
assert.ok(selected && selected !== inactive && selected !== 'rgba(0, 0, 0, 0)', 'Thiếu viền tab đang chọn')
const webgl = await evaluate('!!document.querySelector("#terminal canvas")', frame)
if (!webgl) assert.ok(await evaluate('document.querySelector(".xterm-rows").textContent.includes("Kiểm thử")', frame))
if (!webgl && mode === 'light') {
  const color = await evaluate(`(() => {
    const line = [...document.querySelectorAll('.xterm-rows > div')].find(d => d.textContent.includes('Demo'))
    return getComputedStyle([...line.querySelectorAll('span')].find(s => s.textContent.includes('D'))).color
  })()`, frame)
  const [r,g,b] = color.match(/\d+/g).map(n => Number(n)/255).map(c => c <= 0.04045 ? c/12.92 : ((c+0.055)/1.055)**2.4)
  const ratio = 1.05 / (0.2126*r + 0.7152*g + 0.0722*b + 0.05)
  assert.ok(ratio >= 4.5, 'Tương phản chữ vàng trên Light+ ' + ratio)
}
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
