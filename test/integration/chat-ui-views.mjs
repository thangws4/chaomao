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
    await checkStream(evaluate, until, frame)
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
    const run = expr => evaluate(expr, frame)
    const hover = async selector => {
      const [x, y] = await run(`(() => {
        const r = document.querySelector('${selector}').getBoundingClientRect()
        return [r.x + r.width / 2, r.y + r.height / 2]
      })()`)
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: clip.x + x, y: clip.y + y })
      await until(`document.querySelector('${selector}').matches(':hover')`, 'Thiếu hover ' + selector, frame)
    }
    const capture = async name => {
      assert.ok(await run('!document.activeElement.matches("button,.diff")'), 'Focus thừa ở ' + name)
      assert.ok(await run(`[document.documentElement, ...document.querySelectorAll("header, main, footer, .toolbar, .options")]
        .every(el => el.scrollWidth <= el.clientWidth)`), 'Tràn ngang ở ' + name)
      await wait(180)
      const result = await send('Page.captureScreenshot', { format: 'png', clip })
      const png = Buffer.from(result.data, 'base64')
      assert.ok(png.length < 300000)
      await writeFile(join(process.env.CHAT_UI_CAPTURE, [mode, width, name].join('-') + '.png'), png)
    }
    await run('document.activeElement.blur()')
    await capture('permission')
    assert.ok(await run('(' + previewTab.toString() + ')()'), 'Không phát lại được lượt giả')
    assert.ok(await run(`['nav .active b', 'nav', 'aside span'].every(selector => {
      const el = document.querySelector(selector)
      return el.scrollWidth <= el.clientWidth
    })`), 'Cắt nhãn tab hoặc cảnh báo')
    await capture('welcome')
    await run('window.stage.start()')
    await wait(1050)
    await run('window.stage.work()')
    await run('document.querySelector(".thinking .step").click()')
    await run('document.querySelector(".work .counts").click()')
    await run('document.querySelector(".flyout:not([hidden]) button").click()')
    await run('document.activeElement.blur()')
    await capture('work')
    await run('window.stage.finish()')
    await run('document.querySelector(".work button[aria-expanded=true]")?.click()')
    await hover('.bubble')
    await capture('reader')
    await hover('.work .counts')
    await until('!!document.querySelector(".work .flyout:not([hidden])")', 'Thiếu cây tệp', frame)
    await capture('tree')
    await hover('main')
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
    await run('document.activeElement.blur()')
    await capture('error')
    await run('window.stage.restore()')
    await until('!!document.querySelector(".request") && !!document.querySelector(".diff")', 'Mất quyền hoặc diff', frame)
  }
  await send('Emulation.clearDeviceMetricsOverride')
}

// Use a temporary tab so that the pending ACP request stays intact.
async function checkStream(evaluate, until, frame) {
  const run = expr => evaluate(expr, frame)
  assert.ok(await run(`(() => {
    const original = window.lastPatch
    const current = original.tabs.find(t => t.id === original.active)
    const tab = { ...current, status: 'running', id: crypto.randomUUID() }
    const patch = items => window.dispatchEvent(new MessageEvent('message', { data: {
      type: 'patch', active: tab.id, tabs: [...original.tabs, { ...tab }], patches: [{ tab: tab.id, items }]
    }}))
    const edit = window.readerItems.find(item => item?.diffs?.length)
    const history = Array.from({ length: 296 }, (_, i) => ({
      kind: 'user', id: String(i), attachments: [], get text() { reads++; return 'History' }
    }))
    let reads = 0
    const chunk = { kind: 'assistant', streaming: true, markdown: 'first', id: '298' }
    patch([...history, { kind: 'user', id: '296', attachments: [], text: 'New' },
      { ...edit, id: '297', status: 'in_progress' }, chunk])
    if (!reads) return false
    reads = 0
    window.stream = {
      get reads() { return reads },
      append() {
        chunk.markdown += '\\n\\nnext'
        patch([{ ...chunk }])
      },
      restore() { window.dispatchEvent(new MessageEvent('message', { data: { ...original, patches: [] } })) }
    }
    return true
  })()`), 'Chưa có lịch sử để thử stream')
  for (const selector of ['.work', '.usage']) {
    const popup = selector + ' .popup'
    await run(`document.querySelector('${popup} > button').click()`)
    const open = `!!document.querySelector('${popup} .flyout:not([hidden])')`
    await until(open, 'Thiếu popup ' + selector, frame)
    const top = await run('document.querySelector("main").scrollTop')
    await run('window.stream.append()')
    await until('document.querySelector("main").scrollTop > ' + top, 'Không tự cuộn cuối khi stream', frame)
    await wait(100)
    assert.ok(await run(open), 'Popup tự đóng khi stream ' + selector)
    await run(`document.querySelector('${popup} > button').click()`)
  }
  await wait(1050)
  assert.equal(await run('window.stream.reads'), 0, 'Vẽ lại lịch sử khi stream hoặc đồng hồ chạy')
  await run('window.stream.restore()')
  await until('!!document.querySelector(".request") && !!document.querySelector(".diff")', 'Chưa khôi phục thẻ quyền', frame)
}
