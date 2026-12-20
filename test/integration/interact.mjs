import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { contexts, evaluate, send, socket, violations } from './cdp.mjs'

const action = process.argv[2]
async function until(expression, message, context) {
  for (let i = 0; i < 80; i++) {
    if (await evaluate(expression, context)) return
    await wait(100)
  }
  assert.fail(message)
}
async function enter() {
  for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent',
    { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
}
const picker = 'document.querySelector(".quick-input-widget")'
if (action === 'serialized' || action === 'add-tab') {
  const frame = (await Promise.all(contexts.map(async c =>
    await evaluate('!!document.querySelector("#bar .new")', c) ? c : undefined))).find(Boolean)
  assert.ok(frame, 'Thiếu panel được khôi phục')
  if (action === 'serialized') {
    await until('document.querySelectorAll(".tab.exited").length === 2 && document.querySelectorAll(".xterm").length === 0 && document.querySelector(".ended button")?.textContent === "Khởi động lại"',
      'Serializer không khôi phục danh sách đã kết thúc', frame)
    assert.equal(await evaluate('document.querySelectorAll("[role=tab]")[1].ariaSelected', frame), 'true')
    assert.equal(await evaluate('document.querySelector("header button").ariaExpanded', frame), 'false')
  } else {
    await evaluate('document.querySelector("header button").click()', frame)
    await until('document.querySelector("header button").ariaExpanded === "false"', 'Không thu gọn header', frame)
    await evaluate('document.querySelector(".new").click()', frame)
    await until(picker + '?.querySelector(".monaco-list-row.focused")?.textContent.includes("Demo")', 'Thiếu Demo')
    await enter()
  }
} else if (['change-account', 'three-tabs', 'reused', 'only-demo', 'restart', 'force-stop', 'signal-stop'].includes(action)) {
  const frame = (await Promise.all(contexts.map(async c =>
    await evaluate('!!document.querySelector("#terminal .xterm-rows")', c) ? c : undefined))).find(Boolean)
  assert.ok(frame, 'Thiếu terminal')
  const tabs = 'document.querySelectorAll("[role=tab]")'
  const terminal = 'document.querySelector(".xterm-rows")?.textContent'
  const check = async (n, mode) => until(tabs + '.length === ' + n + ' && ' + terminal +
    '.includes("PANEL_READY ' + mode + '")', 'Sai env hoặc mất nội dung ' + mode, frame)
  if (action === 'change-account') {
    await check(1, 'isolated')
    assert.ok(await evaluate('document.querySelector("footer").textContent.includes("1.0.0")', frame))
    await evaluate('document.querySelector(".switch").click()', frame)
    const row = `[...document.querySelectorAll('.quick-input-widget .monaco-list-row .label-name')]
      .find(r => r.offsetHeight && r.textContent.trim() === 'System default')`
    await until('!!' + row, 'Thiếu System default')
    const { x, y, width, height } = await evaluate(row + '.getBoundingClientRect().toJSON()')
    for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent',
      { type, button: 'left', x: x + width / 2, y: y + height / 2, clickCount: 1 })
    await check(2, 'default')
  } else if (action === 'three-tabs') {
    await check(3, 'isolated')
    await until('document.activeElement?.tagName === "TEXTAREA"', 'Không focus sau reload', frame)
    const pid = await evaluate(terminal + '.match(/PANEL_READY isolated (\\d+)/)?.[1]', frame)
    assert.ok(pid)
    execFileSync('xdotool', ['key', 'ctrl+Page_Up'])
    await check(3, 'default')
    execFileSync('xdotool', ['key', 'F6', 'Home'])
    await check(3, 'isolated')
    await until('document.activeElement === ' + tabs + '[0]', 'Mất focus tab sau Home', frame)
    assert.ok(!await evaluate(terminal + '.includes("isolated ' + pid + '")', frame))
    assert.equal(await evaluate('[...document.querySelectorAll("header progress")].map(p => p.value).join()', frame), '38,71')
    await evaluate(tabs + '[2].dispatchEvent(new MouseEvent("auxclick",{button:1,bubbles:true}))', frame)
  } else if (action === 'signal-stop') {
    await check(2, 'isolated')
    await evaluate('document.querySelector(".tools button:last-child").click()', frame)
    await until('document.querySelector("footer").textContent.includes("(130)")', 'Mất mã SIGINT', frame)
    await wait(1800)
    assert.ok(await evaluate('document.querySelector("footer").textContent.includes("Shell đang chạy")', frame))
  } else if (action === 'restart' || action === 'force-stop') {
    await check(1, 'isolated')
    await evaluate('document.querySelector(".tools button:last-child").click()', frame)
    if (action === 'restart') {
      await until(terminal + '.includes("INTERRUPTED") && document.querySelector("footer").textContent.includes("(130)")',
        'Thiếu SIGINT hoặc mã thoát', frame)
      await evaluate('document.querySelector(".restart").click()', frame)
    } else {
      await until('!!document.querySelector(".ended button")', 'Thiếu timeout khi CLI bỏ qua SIGINT', frame)
      await check(1, 'isolated')
    }
  } else if (action === 'reused') {
    await check(2, 'default')
    await evaluate('document.querySelector("footer .native").click()', frame)
  } else await check(1, 'isolated')
  assert.equal(violations, 0)
} else if (['search-copy', 'paste', 'theme-link', 'alt-k'].includes(action)) {
  const frame = (await Promise.all(contexts.map(async c =>
    await evaluate('!!document.querySelector("#terminal .xterm-rows")', c) ? c : undefined))).find(Boolean)
  assert.ok(frame, 'Không có DOM terminal')
  const rows = 'document.querySelector(".xterm-rows")'
  const key = (...keys) => execFileSync('xdotool', ['key', '--clearmodifiers', ...keys])
  const green = '[...document.querySelectorAll(".xterm-rows > div")].find(d => d.textContent.includes("NEEDLE")).querySelector("span")'
  if (action === 'search-copy') {
    await until(rows + '.textContent.includes("NEEDLE")', 'Thiếu màu thử', frame)
    assert.ok(!await evaluate(rows + '.textContent.includes("printf")', frame))
    await evaluate('window.darkGreen = getComputedStyle(' + green + ').color', frame)
    key('ctrl+f')
    await until('document.activeElement === document.querySelector(".find input")', 'Thiếu tìm kiếm', frame)
    await send('Input.insertText', { text: 'NEEDLE' })
    await until('!!document.querySelector(".xterm-selection > div")', 'Không chọn kết quả', frame)
    key('Escape', 'ctrl+shift+c')
    await wait(250)
  } else if (action === 'paste') {
    key('ctrl+shift+v')
    await until(rows + '.textContent.includes("PASTE_OK")', 'Sai byte bracketed paste', frame)
    // Linux middle-click delivers PRIMARY directly to xterm's textarea.
    await evaluate(String.raw`(() => {
      const clipboardData = new DataTransfer()
      clipboardData.setData('text/plain', 'a\x1b[201~\nb\x9b200~')
      document.querySelector('.xterm textarea').dispatchEvent(new ClipboardEvent('paste', {
        clipboardData, bubbles: true, cancelable: true
      }))
    })()`, frame)
    await until(rows + '.textContent.includes("PRIMARY_OK")', 'Sai byte khi dán PRIMARY vào xterm', frame)
  } else if (action === 'theme-link') {
    await wait(600)
    const diag = await evaluate('[window.darkGreen,getComputedStyle(' + green + ').color,getComputedStyle(' + green + ').fontSize,document.body.className,getComputedStyle(document.body).getPropertyValue("--vscode-terminal-ansiGreen")].join("/")', frame)
    await until('window.darkGreen && getComputedStyle(' + green + ').color !== window.darkGreen && getComputedStyle(' + green +
      ').fontSize === "16px"', 'Màu hoặc font không đổi ' + diag, frame)
    const rect = await evaluate('[...document.querySelectorAll(".xterm-rows > div")].find(d => d.textContent.includes("sample.txt")).getBoundingClientRect().toJSON()', frame)
    const iframe = await evaluate('[...document.querySelectorAll("iframe")].find(f => f.getBoundingClientRect().x > innerWidth / 3).getBoundingClientRect().toJSON()')
    const point = { x: iframe.x + rect.x + 25, y: iframe.y + rect.y + rect.height/2 }
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point })
    await wait(200)
    for (const modifiers of [0, 2]) {
      for (const type of ['mousePressed','mouseReleased']) {
        await send('Input.dispatchMouseEvent', { type, button: 'left', clickCount: 1, modifiers, ...point })
      }
      if (!modifiers) {
        await wait(300)
        assert.equal(await evaluate('document.hasFocus()', frame), true, 'Click thường đã mở file')
      }
    }
  } else {
    key('alt+k')
    await until(rows + '.textContent.includes("SELECTION_OK")', 'Alt+K hoặc dán hai lần', frame)
    key('ctrl+c')
    await until(rows + '.textContent.includes("CTRL_C_OK")', 'Ctrl+C bị nuốt', frame)
    const uri = JSON.stringify('file://' + process.env.HOME + '/drop%20file')
    await evaluate(`(() => {
      const dataTransfer = new DataTransfer()
      dataTransfer.setData('text/uri-list', ${uri})
      document.querySelector('#terminal').dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true }))
    })()`, frame)
    await until(rows + '.textContent.includes("DROP_OK")', 'Sai đường dẫn đã quote', frame)
    await evaluate('document.querySelector("#terminal").dispatchEvent(new MouseEvent("contextmenu", {bubbles:true}))', frame)
    await until('document.querySelectorAll(".context:not([hidden]) button").length === 4', 'Thiếu menu', frame)
    key('Escape')
  }
  assert.equal(violations, 0)
} else if (action === 'panel' || action === 'restored') {
  const frame = (await Promise.all(contexts.map(async c =>
    await evaluate('!!document.querySelector("#terminal .xterm-rows")', c) ? c : undefined))).find(Boolean)
  assert.ok(frame, 'Không thấy xterm DOM')
  const rows = 'document.querySelector(".xterm-rows").textContent'
  const key = (...keys) => execFileSync('xdotool', ['key', '--clearmodifiers', ...keys])
  if (action === 'restored') {
    await until(rows + '.includes("ROUND-TRIP")', 'Mất màn hình khi hủy đóng panel', frame)
    await until('document.hasFocus() && document.activeElement?.tagName === "TEXTAREA"', 'Chưa focus lại', frame)
    execFileSync('xdotool', ['type', '--delay', '15', 'echo RESTORED'])
    key('Return')
    await until('[...document.querySelectorAll(".xterm-rows > div")].some(d => d.textContent.trim() === "RESTORED")',
      'PTY không hoạt động sau khi hủy đóng', frame)
  } else {
    await until(rows + '.includes("PANEL_READY")', 'Không thấy CLI giả lập', frame)
    const focused = 'document.hasFocus() && document.activeElement?.tagName === "TEXTAREA"'
    await until(focused, 'Chưa focus terminal', frame)
    const shortcuts = ['ctrl+p', 'ctrl+shift+j', 'ctrl+Escape']
    for (const [i, shortcut] of shortcuts.entries()) {
      // Let the workbench observe focus between Quick Inputs. The test
      // command on Ctrl+Shift+J counts invocations without opening a picker.
      await wait(550)
      key(shortcut)
      if (shortcut !== 'ctrl+shift+j') {
        await until(picker + '?.offsetHeight > 0 && ' + picker + '.contains(document.activeElement)', shortcut + ' bị nuốt')
        await until('!document.hasFocus()', 'Terminal chưa nhường focus', frame)
        if (shortcut === 'ctrl+Escape') await until(picker + '?.textContent.includes("System default")', 'Sai lệnh mở terminal')
        // Wait for the webview host's focus poll before dismissing the picker.
        await wait(350)
        key('Escape')
        await until('!' + picker + '?.offsetHeight', 'Không đóng được Quick Input')
      }
      await until(focused, 'Mất focus sau ' + shortcut, frame)
      key('a', 'Return')
      await until(rows + '.includes("INPUT_ONCE_' + i + '")', 'PTY không nhận đúng một ký tự', frame)
    }
    const type = text => {
      execFileSync('xdotool', ['type', '--delay', '15', text])
      key('Return')
    }
    type('echo ROUND-TRIP; stty size')
    const sizes = '[...document.querySelectorAll(".xterm-rows > div")].map(d => d.textContent.trim()).filter(t => /^[0-9]+ [0-9]+$/.test(t))'
    await until(sizes + '.length > 0', 'Thiếu stty size', frame)
    assert.ok(await evaluate('[...document.querySelectorAll(".xterm-rows > div")].some(d => d.textContent.trim() === "ROUND-TRIP")', frame))
    const first = await evaluate(sizes + '.at(-1)', frame)
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1020, deviceScaleFactor: 1, mobile: false })
    await until('document.querySelector(".xterm-rows").childElementCount !== ' + Number(first.split(' ')[0]), 'Không fit lại panel', frame)
    type('stty size')
    await until(sizes + '.at(-1) !== ' + JSON.stringify(first) + ' && ' + sizes + '.length > 0', 'PTY không resize', frame)
    const next = await evaluate(sizes + '.at(-1)', frame)
    assert.equal(Number(next.split(' ')[0]), await evaluate('document.querySelector(".xterm-rows").childElementCount', frame))
    assert.notEqual(next.split(' ')[1], first.split(' ')[1])
    await send('Emulation.clearDeviceMetricsOverride')
  }
  assert.equal(violations, 0)
} else if (action === 'confirm-panel' || action === 'cancel-panel') {
  const button = `[...document.querySelectorAll('[role="button"],button')].find(b => b.textContent.includes('Đóng phiên') && b.textContent.length < 20)`
  await until('!!' + button, 'Thiếu xác nhận đóng panel')
  if (action === 'cancel-panel') execFileSync('xdotool', ['key', 'Escape'])
  else await evaluate(button + '.click()')
} else if (action === 'isolated' || action === 'add') {
  // Stable may focus the list instead of the filter after disposing an editor.
  // Pick the visible label directly, independent of focus and extra row details.
  const isolated = action === 'isolated'
  const label = isolated ? 'Codex' : 'Codex · System default'
  const row = `[...document.querySelectorAll('.quick-input-widget .monaco-list-row .label-name')]
    .find(r => r.offsetHeight && r.textContent.trim() === ${JSON.stringify(label)})`
  await until('!!' + row, 'Thiếu lựa chọn ' + label)
  const { x, y, width, height } = await evaluate(row + '.getBoundingClientRect().toJSON()')
  for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent',
    { type, button: 'left', x: x + width / 2, y: y + height / 2, clickCount: 1 })
  await until(picker + `?.innerText.includes("Tên tài khoản") &&
    document.activeElement === document.querySelector(".quick-input-widget input:focus") &&
    document.activeElement.value === "${isolated ? '' : 'System default'}"`, 'Chưa mở InputBox')
  if (isolated) await send('Input.insertText', { text: 'Demo' })
  await enter()
} else if (action === 'open' || action === 'remove') {
  await until(picker + '?.querySelector(".monaco-list-row.focused")?.textContent.includes("System default")',
    'Không có tài khoản đã thêm')
  await enter()
  if (action === 'remove') {
    await until(`[...document.querySelectorAll('[role="button"],button')]
      .some(b => b.textContent.includes('Chỉ xóa khỏi danh sách'))`, 'Thiếu xác nhận xóa')
    await evaluate(`[...document.querySelectorAll('[role="button"],button')]
      .find(b => b.textContent.includes('Chỉ xóa khỏi danh sách')).click()`)
  }
} else {
  let frame
  for (const context of contexts) if (await evaluate('!!document.querySelector("main header .sort")', context)) frame = context
  assert.ok(frame, 'Không tìm thấy sidebar')
  if (action === 'empty') {
    await until('!!document.querySelector(".empty") && !document.querySelector("article")', 'Sidebar chưa rỗng', frame)
  } else if (action === 'missing') {
    await until('document.querySelector(".note code")?.textContent === "codex"', 'Thiếu cảnh báo khi dò CLI lỗi', frame)
  } else if (action === 'recovered') {
    await until('!document.querySelector(".note") && !!document.querySelector(".dot.not_signed_in")',
      'Vẫn báo thiếu CLI dù app-server đã trả lời', frame)
  } else if (action === 'remove-default') {
    const row = `document.querySelector('article .name[title="System default"]').closest('article')`
    await evaluate(row + '.querySelector("button[aria-expanded]").click()', frame)
    await until('!!' + row + '.querySelector(".remove")', 'Thiếu nút xóa', frame)
    await evaluate(row + '.querySelector(".remove").click()', frame)
    const button = `[...document.querySelectorAll('[role="button"],button')]
      .find(b => b.textContent.includes('Chỉ xóa khỏi danh sách'))`
    await until('!!' + button, 'Thiếu xác nhận xóa')
    await evaluate(button + '.click()')
    await until('document.querySelectorAll("article").length === 1', 'Thiếu cập nhật sau khi xóa', frame)
  } else if (action === 'switch') {
    const button = `document.querySelector('article .name[title="System default"]')`
    await until('!!' + button, 'Thiếu tài khoản mặc định', frame)
    await evaluate(button + '.click()', frame)
  } else if (action === 'quota') {
    await until(`document.querySelector("article .plan")?.textContent === "team" &&
      [...document.querySelectorAll("article progress")].map(p => p.value).join() === "38,71"`,
      'Chưa cập nhật gói và hai hạn mức sau đăng nhập khi tắt polling', frame)
  } else {
    assert.ok(action === 'shift' || action === 'play')
    await until('!!document.querySelector("article .name")', 'Thiếu nút mở', frame)
    if (action === 'play') await evaluate('document.querySelector("article .name").click()', frame)
    else await evaluate(`document.querySelector("article .name").dispatchEvent(new MouseEvent('click',{bubbles:true,shiftKey:true}))`, frame)
  }
}
socket.close()
