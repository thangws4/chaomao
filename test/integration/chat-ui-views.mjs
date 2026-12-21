import { previewTab } from './reader.mjs'
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

export async function run({ contexts, evaluate, until, send }) {
  let frame
  for (const ctx of contexts) if (await evaluate('!!document.querySelector("footer textarea")', ctx)) frame = ctx
  assert.ok(frame, 'Thiếu chat')
  const mode = process.env.CHAT_UI_THEME
  if (!mode) {
    await evaluate('document.querySelector(".request [data-kind=reject_once]").click()', frame)
    await until('document.querySelector("main ~ .sr").textContent.includes("Đã từ chối")', 'Không đọc tin hoàn chỉnh', frame)
    await evaluate('document.querySelector(".diff button:last-child").click()', frame)
    return
  }
  await send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1120, deviceScaleFactor: 1, mobile: false })
  await wait(700)
  const theme = mode === 'contrast' ? 'high-contrast' : mode
  assert.ok(await evaluate(`document.body.classList.contains('vscode-${theme}')`, frame), 'Sai theme')
  assert.ok(await evaluate('!!document.querySelector(".request") && !!document.querySelector(".diff")', frame), 'Thiếu quyền hoặc diff')
  const bounds = () => evaluate(`(() => {
    const rect = document.querySelector('.part.auxiliarybar .view-agentAccounts-chatView')
      ?.closest('.pane')?.querySelector('.pane-body')?.getBoundingClientRect()
    if (!rect) return
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, scale: 1 }
  })()`)
  for (const width of [320, 480]) {
    const before = await bounds()
    const x = await evaluate(`(() => {
      const edges = Array.from(document.querySelectorAll('.monaco-sash.vertical'), e => e.getBoundingClientRect())
      const edge = edges.find(r => r.height > 200 && Math.abs(r.x + r.width / 2 - ${before.x}) < 6)
      return edge && edge.x + edge.width / 2
    })()`)
    assert.ok(x, 'Thiếu thanh chia dọc')
    const drag = (type, x, buttons) => send('Input.dispatchMouseEvent', { type, x, y: before.y + 100, button: 'left', buttons, clickCount: 1 })
    await drag('mouseMoved', x, 0)
    await drag('mousePressed', x, 1)
    await drag('mouseMoved', x + before.width - width, 1)
    await wait(80)
    await drag('mouseReleased', x + before.width - width, 0)
    await wait(300)
    const clip = await bounds()
    assert.equal(clip.width, width, 'Sai chiều rộng ' + clip.width)
    assert.equal(await evaluate('innerWidth', frame), width)
    const capture = async name => {
      await wait(180)
      const result = await send('Page.captureScreenshot', { format: 'png', clip })
      const png = Buffer.from(result.data, 'base64')
      assert.ok(png.length < 300000)
      await writeFile(join(process.env.CHAT_UI_CAPTURE, [mode, width, name].join('-') + '.png'), png)
    }
    const run = expr => evaluate(expr, frame)
    assert.ok(await run(`[document.documentElement, ...document.querySelectorAll("header, main, footer, .toolbar, .options")]
      .every(el => el.scrollWidth <= el.clientWidth)`), 'Tràn ngang khung quyền')
    await capture('permission')
    assert.ok(await run('(' + previewTab.toString() + ')()'), 'Không phát lại được lượt giả')
    await capture('welcome')
    await run('window.stage.start()')
    await wait(1050)
    await run('window.stage.work()')
    await run('document.querySelector(".thinking .step").click()')
    await run('document.querySelector(".work .counts").click()')
    await run('document.querySelector(".flyout:not([hidden]) button").click()')
    await capture('work')
    await run('window.stage.finish()')
    await run('document.querySelector(".work button[aria-expanded=true]")?.click()')
    await run('document.querySelector(".userActions button").focus()')
    await capture('reader')
    await run('document.querySelector(".work .popup button").focus()')
    await run('document.querySelector(".work .counts").click()')
    await capture('tree')
    await run(`(() => {
      const input = document.querySelector('textarea')
      input.focus()
      input.value = '/he'
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })()`)
    await until('!!document.querySelector(".picker button")', 'Thiếu danh sách lệnh', frame)
    await capture('composer')
    await run(`(() => {
      const input = document.querySelector('textarea')
      input.value = ''
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })()`)
    await run('window.stage.error()')
    await run('document.querySelector("textarea").focus()')
    await capture('error')
    await run('window.stage.restore()')
    await until('!!document.querySelector(".request") && !!document.querySelector(".diff")', 'Mất quyền hoặc diff', frame)
  }
  await send('Emulation.clearDeviceMetricsOverride')
}
