import { writeFile } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { contexts, socket, errors, violations, evaluate, send } from './cdp.mjs'
import { checkMenu } from './action-menu.cjs'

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
assert.ok(await evaluate('document.querySelector("article").textContent.includes("5d 03h")', frame))
assert.ok(await evaluate('document.querySelector(".stale").textContent.includes("3 days ago")', frame))
assert.ok(await evaluate('document.body.classList.contains("vscode-' + (mode === 'contrast' ? 'high-contrast' : mode === 'custom' ? 'light' : mode) + '")', frame))
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1050, deviceScaleFactor: 1, mobile: false })
await wait(500)
for (const width of [516, 320, 225]) {
  await resizeSidebar(width)
  assert.ok(await evaluate(`[document.documentElement,
    ...document.querySelectorAll(".line,.meta,.identity,.quota,.summary,.reset")]
    .every(el => el.scrollWidth <= el.clientWidth)`, frame), `Account details overflow at ${width}px`)
  assert.equal(await evaluate('document.querySelector(".credits strong")?.textContent', frame), '0')
  assert.equal(await evaluate('document.querySelector("article .terminals")?.ariaLabel', frame), 'Open terminals: 1')
  const image = await send('Page.captureScreenshot', { format: 'png' })
  await writeFile(width === 516 ? file : file.replace(/\.png$/, `-${width}.png`), Buffer.from(image.data, 'base64'))
  if (width === 320) {
    const read = expr => evaluate(expr, frame)
    await checkMenu(read, send, 'article .quick-actions [aria-expanded]', mode === 'custom')
    assert.ok(await read(`['Rename', 'Sign in again', 'Open new terminal', 'Move down', 'Remove account']
      .every(name => document.querySelector('article .actions').textContent.includes(name))`))
    const menu = await send('Page.captureScreenshot', { format: 'png' })
    await writeFile(file.replace(/\.png$/, '-320-menu.png'), Buffer.from(menu.data, 'base64'))
    await read('document.activeElement.dispatchEvent(new KeyboardEvent("keydown", {key:"Escape", bubbles:true}))')
    assert.ok(await read('!document.querySelector(".actions") && document.activeElement.matches("[aria-expanded=false]")'))
    // A real click anywhere else closes the menu. The last account opens it upwards.
    const sidebar = await evaluate(`(() => { const r = document.querySelector('.part.sidebar .pane-body').getBoundingClientRect(); return [r.x, r.y] })()`)
    for (const row of ['article', 'section:last-of-type article:last-of-type']) {
      await read(`[...document.querySelectorAll('${row}')].at(-1).querySelector('.quick-actions [aria-expanded]').click()`)
      assert.ok(await read(`(() => { const r = document.querySelector('.actions').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.width < innerWidth - 60 })()`), 'The account menu is cut off')
      const [x, y] = await read(`(() => { const r = document.querySelector('article .email, article .meta').getBoundingClientRect(); return [r.x + 4, r.y + r.height / 2] })()`)
      if (await read(`document.elementFromPoint(${x}, ${y})?.closest('.menu-anchor') !== null`)) continue
      for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: sidebar[0] + x, y: sidebar[1] + y, button: 'left', clickCount: 1 })
      await wait(100)
      assert.ok(await read('!document.querySelector(".actions")'), 'A click elsewhere left the account menu open')
    }
  }
}
if (mode === 'contrast') {
  await evaluate(`document.querySelector('article .name').dispatchEvent(new KeyboardEvent("keydown", {key:"ArrowDown", altKey:true, bubbles:true}))`, frame)
}
console.log(mode + ' · DevTools Log/Runtime · CSP violations=' + violations + ' · webview errors=' + errors)
assert.equal(violations + errors, 0)
socket.close()

async function resizeSidebar(width) {
  const before = await evaluate('innerWidth', frame)
  if (before === width) return
  const sash = await evaluate(`(() => {
    const sidebar = document.querySelector('.part.sidebar').getBoundingClientRect()
    const edge = Array.from(document.querySelectorAll('.monaco-sash.vertical'), el => el.getBoundingClientRect())
      .find(r => r.height > 200 && Math.abs(r.x + r.width / 2 - sidebar.right) < 6)
    return edge && { x: edge.x + edge.width / 2, y: sidebar.y + 100 }
  })()`)
  assert.ok(sash, 'No vertical sash at the sidebar edge')
  const target = sash.x + width - before
  const drag = (type, x, buttons) => send('Input.dispatchMouseEvent',
    { type, x, y: sash.y, button: 'left', buttons, clickCount: 1 })
  await drag('mouseMoved', sash.x, 0)
  await drag('mousePressed', sash.x, 1)
  await drag('mouseMoved', target, 1)
  await wait(80)
  await drag('mouseReleased', target, 0)
  await wait(300)
  const actual = await evaluate('innerWidth', frame)
  // Sash coordinates and the webview's inner width are rounded separately.
  assert.ok(Math.abs(actual - width) <= 1, `Sidebar resize: ${actual}px instead of ${width}px`)
}
