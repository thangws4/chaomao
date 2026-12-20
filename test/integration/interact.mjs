import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { contexts, evaluate, send, socket, errors, violations } from './cdp.mjs'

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
if (action === 'isolated') {
  await until(picker + '?.innerText.includes("Codex")', 'Chưa mở QuickPick')
  await send('Input.insertText', { text: 'Codex' })
  await until(picker + '?.querySelector(".monaco-list-row.focused")?.textContent.trim() === "Codex"',
    'Thiếu lựa chọn Codex riêng')
  await enter()
  await until(picker + '?.innerText.includes("Tên tài khoản")', 'Chưa mở InputBox')
  await send('Input.insertText', { text: 'Demo' })
  await enter()
} else if (action === 'agy' || action === 'pick-chat') {
  await until(picker + '?.innerText.includes("Antigravity")', 'Thiếu Antigravity')
  await send('Input.insertText', { text: action === 'agy' ? 'Antigravity System default' : 'System default' })
  await until(picker + '?.querySelector(".monaco-list-row.focused")?.textContent.includes("Antigravity")', 'Thiếu lựa chọn')
  await enter()
  if (action === 'agy') {
    await until('document.activeElement?.value === "System default"', 'Thiếu tên')
    await enter()
  }
} else if (action === 'add') {
  await until(picker + '?.innerText.includes("Codex")', 'Chưa mở QuickPick')
  await send('Input.insertText', { text: 'Codex System default' })
  await until(picker + '?.querySelector(".monaco-list-row.focused")?.textContent.includes("Codex · System default")',
    'Không thấy lựa chọn System default')
  await enter()
  await until('document.activeElement?.value === "System default"', 'Chưa mở InputBox')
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
} else if (['chat', 'tabs', 'serialized'].includes(action)) {
  let frame
  for (const ctx of contexts) if (await evaluate('!!document.querySelector("footer textarea")', ctx)) frame = ctx
  assert.ok(frame, 'Không thấy chat')
  const check = (expr, message) => until(expr, message, frame)
  const click = selector => evaluate(`document.querySelector("${selector}").click()`, frame)
  const prompt = async value => {
    await evaluate(`(() => {const input=document.querySelector('textarea'); input.value='${value}';input.dispatchEvent(new Event('input',{bubbles:true}))})()`, frame)
    await check('!!document.querySelector("footer button:enabled")', 'Không gửi được')
    await click('footer button')
  }
  const ready = 'document.querySelector("footer small").textContent === "Sẵn sàng"'
  await check(ready, 'Chưa mở được phiên')
  if (action === 'chat') {
    await check('document.querySelector("aside")?.textContent.includes("không thể hoàn tác")', 'Thiếu cảnh báo quyền CLI')
    await prompt('permission')
    await check('!!document.querySelector(".permission button:enabled")', 'Thiếu quyền')
    await check('document.querySelector(".assistant")?.textContent.includes("blue boat") && !!document.querySelector(".thinking") && !!document.querySelector(".plan")', 'Không nhận đủ stream')
    await click('[data-kind=reject_once]')
    await check('document.querySelector(".tool")?.textContent.includes("Thất bại") && ' + ready, 'Không từ chối được')
    await prompt('wait')
    await check('document.querySelectorAll(".thinking").length === 2', 'Chưa chạy lượt chờ')
    await click('footer button')
    await check('document.querySelector(".notice")?.textContent.includes("hủy") && ' + ready, 'Không dừng được')
    await prompt('error')
    await check('document.querySelector(".error")?.textContent.includes("hạn mức") && !document.body.textContent.includes("private detail")', 'Sai thông báo lỗi')
    await prompt('read')
    await check('document.querySelector(".assistant .link")?.textContent === "sample.txt:2"', 'Thiếu kết quả đọc tệp')
    await click('.assistant .link')
  } else {
    await check('document.querySelectorAll("nav span").length === 2', 'Không đủ tab')
    if (action === 'tabs') {
      assert.ok(await evaluate('!document.querySelector("article")', frame))
      await click('nav span button')
      await check('!!document.querySelector(".permission")', 'Mất lịch sử tab')
    } else {
      await check('document.querySelector(".assistant")?.textContent.includes("blue boat") && document.querySelector(".user")?.textContent.includes("Reply with")', 'Thiếu lịch sử load')
      await click('nav .active button:last-child')
      await check('document.querySelectorAll("nav span").length === 1 && !!document.querySelector(".assistant")', 'Tab thứ hai chưa load')
    }
  }
  assert.equal(errors + violations, 0)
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
  } else if (action === 'play') {
    await evaluate('document.querySelector("article .codicon-play").click()', frame)
  } else if (action === 'quota') {
    await until(`document.querySelector("article .plan")?.textContent === "team" &&
      [...document.querySelectorAll("article progress")].map(p => p.value).join() === "38,71"`,
      'Chưa cập nhật gói và hai hạn mức sau đăng nhập khi tắt polling', frame)
  } else {
    assert.equal(action, 'shift')
    await until('!!document.querySelector("article .name")', 'Thiếu nút mở', frame)
    await evaluate(`document.querySelector("article .name").dispatchEvent(new MouseEvent('click',{bubbles:true,shiftKey:true}))`, frame)
  }
}
socket.close()
