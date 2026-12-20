import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { contexts, evaluate, socket, send } from './cdp.mjs'

// Only compare the terminal. Workbench notifications and its status bar
// can change between the reference and the flow-controlled run.
const frame = await evaluate('document.querySelector("iframe").getBoundingClientRect().toJSON()')
let area
for (const c of contexts) {
  area = await evaluate('document.querySelector(".xterm-rows")?.getBoundingClientRect().toJSON()', c)
  if (!area) continue
  assert.equal(await evaluate('document.querySelector(".xterm-rows").childElementCount', c), 49)
  assert.ok(await evaluate('document.querySelector(".xterm-rows").textContent.includes("界🌍đà")', c))
  break
}
assert.ok(area && area.width > 0 && area.height > 0 && area.right <= frame.width && area.bottom <= frame.height)
const clip = { x: frame.x + area.x, y: frame.y + area.y, width: area.width, height: area.height, scale: 1 }
const image = await send('Page.captureScreenshot', { format: 'png', clip })
console.log(createHash('sha256').update(image.data).digest('hex'))
socket.close()
