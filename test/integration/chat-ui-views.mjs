import { previewTab, resizeChat } from './reader.mjs'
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
  for (const width of [320, 480]) {
    const clip = await resizeChat({ evaluate, send }, frame, width)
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
    assert.ok(await run(`['nav .active b', 'aside span'].every(selector => {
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
    await until(`(() => {
      const el = document.getElementById('item-12')
      return el?.className === 'notice' && !el.querySelector('.bubble, button') && el.textContent.includes('Codex · b finished: Review') && el.textContent.includes('did not finish: Tests')
    })()`, 'Task results look like a message of the user', frame)
    await run('document.activeElement.blur()')
    await capture('error')
    await run('window.stage.crowd()')
    // The bar has no scrollbar, so the active tab must be in view and a list must have the others.
    await until(`(() => {
      const nav = document.querySelector('nav'), a = nav.getBoundingClientRect(), b = nav.querySelector('.active').getBoundingClientRect()
      return !!document.querySelector('.all-tabs') && nav.offsetHeight === nav.clientHeight && b.left >= a.left - 1 && b.right <= a.right + 1
    })()`, 'The active tab is hidden, or the list of tabs is missing', frame)
    await capture('tabs')
    await run(`document.querySelector('nav').dispatchEvent(new WheelEvent('wheel', { deltaY: -60, bubbles: true }))`)
    await hover('nav span:nth-last-child(2) button')
    await until('getComputedStyle(document.querySelector("nav span:nth-last-child(2) button:last-child")).opacity === "1"', 'No close button under the pointer', frame)
    await capture('tabs-hover')
    await run('document.querySelector(".all-tabs").click()')
    await until(`(() => {
      const list = document.querySelector('.tab-list'), box = list?.getBoundingClientRect()
      return list?.querySelectorAll('button').length === document.querySelectorAll('nav > span').length && box.left >= 0 && box.right <= innerWidth && list.scrollWidth <= list.clientWidth
    })()`, 'The list of tabs is incomplete or outside the view', frame)
    await capture('tabs-list')
    await run('document.querySelector(".tab-list .active").click()')
    await until('!document.querySelector(".tab-list")', 'The list of tabs stayed open', frame)
    await hover('main')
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
    const tab = { ...current, route: undefined, segments: undefined, status: 'running', id: crypto.randomUUID() }
    const patch = items => window.dispatchEvent(new MessageEvent('message', { data: {
      type: 'patch', active: tab.id, tabs: [...original.tabs, { ...tab }], patches: [{ tab: tab.id, items }]
    }}))
    const edit = window.readerItems.find(item => item?.diffs?.length)
    const history = Array.from({ length: 296 }, (_, i) => ({
      kind: 'user', id: String(i), attachments: [], get text() { reads++; return 'History' }
    }))
    let reads = 0, next = 299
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
      add(n) {
        const items = Array.from({ length: n }, () => ({ kind: 'user', id: String(next++), attachments: [], text: 'New ' + next }))
        patch(items)
      },
      restore() { window.dispatchEvent(new MessageEvent('message', { data: { ...original, patches: [] } })) }
    }
    return true
  })()`), 'Chưa có lịch sử để thử stream')
  const popup = '.work .popup'
  await run(`document.querySelector('${popup} > button').click()`)
  const open = `!!document.querySelector('${popup} .flyout:not([hidden])')`
  await until(open, 'Thiếu cây tệp', frame)
  const top = await run('document.querySelector("main").scrollTop')
  await run('window.stream.append()')
  await until('document.querySelector("main").scrollTop > ' + top, 'Không tự cuộn cuối khi stream', frame)
  await wait(100)
  assert.ok(await run(open), 'Cây tệp tự đóng khi stream')
  await run(`document.querySelector('${popup} > button').click()`)
  await wait(1050)
  assert.equal(await run('window.stream.reads'), 0, 'Vẽ lại lịch sử khi stream hoặc đồng hồ chạy')
  // A long conversation keeps growing while the user reads above, and follows again from the end.
  const main = 'document.querySelector("main")', atEnd = `${main}.scrollHeight - ${main}.clientHeight - ${main}.scrollTop < 24`
  await run('window.stream.add(20)')
  await until(atEnd, 'A new message is out of view', frame)
  await run(`${main}.lastElementChild.style.minHeight = '400px'`)
  await wait(200)
  assert.ok(await run(atEnd), 'The end is out of view after the message grew')
  await run(`${main}.scrollTop -= 200`)
  await wait(200)
  const reading = await run(`${main}.scrollTop`)
  await run('window.stream.add(5)')
  await until('!!document.querySelector(".jump")', 'No button to the newest message', frame)
  assert.deepEqual(await run(`[${main}.scrollTop, ${main}.lastElementChild.matches("article")]`), [reading, true], 'The place moved or new messages are hidden')
  await run(`${main}.scrollTop = ${main}.scrollHeight`)
  await until('!document.querySelector(".jump")', 'Scrolling to the end does not follow again', frame)
  await run('window.stream.add(1)')
  await until(atEnd, 'The conversation does not follow after scrolling to the end', frame)
  await run('window.stream.restore()')
  await until('!!document.querySelector(".request") && !!document.querySelector(".diff")', 'Chưa khôi phục thẻ quyền', frame)
}
