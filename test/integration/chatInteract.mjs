import assert from 'node:assert/strict'

export async function run({ action, contexts, evaluate, until, enter, picker, send }) {
  if (action === 'agy' || action === 'pick-chat') {
    await until(picker + '?.innerText.includes("Antigravity")', 'Thiếu Antigravity')
    await send('Input.insertText', { text: action === 'agy' ? 'Antigravity System default' : 'System default' })
    await until(picker + '?.querySelector(".monaco-list-row.focused")?.textContent.includes("Antigravity")', 'Thiếu lựa chọn')
    await enter()
    if (action === 'agy') {
      await until('document.activeElement?.value === "System default"', 'Thiếu tên')
      await enter()
    }
    return
  }
  const bar = 'document.querySelector(".part.auxiliarybar")'
  if (action === 'hidden') {
    await until('!' + bar + '?.offsetWidth', 'Thanh bên phụ vẫn hiện')
    return
  }
  const view = `document.querySelector('.part.auxiliarybar [id="workbench.view.extension.agentChat"] .view-agentAccounts-chatView')`
  await until(bar + '?.offsetWidth && !!' + view, 'Agent Chat không ở thanh bên phụ')
  if (action === 'restricted' || action === 'removed') {
    const expected = action === 'restricted' ? 'Trust this workspace to use Agent Chat' : 'New session'
    for (const ctx of contexts) {
      if (await evaluate('document.body?.innerText.includes("' + expected + '") && !document.querySelector("textarea")', ctx)) return
    }
    assert.fail('Thiếu thông báo ' + expected)
  }
  let frame
  for (const ctx of contexts) if (await evaluate('!!document.querySelector("footer textarea")', ctx)) frame = ctx
  assert.ok(frame, 'Không thấy chat')
  const check = (expr, message) => until(expr, message, frame)
  const click = selector => evaluate(`document.querySelector("${selector}").click()`, frame)
  const prompt = async value => {
    await evaluate(`(() => {const input=document.querySelector('textarea'); input.value='${value}';input.dispatchEvent(new Event('input',{bubbles:true}))})()`, frame)
    await check('!!document.querySelector("footer .send:enabled")', 'Không gửi được')
    await click('footer .send')
  }
  const ready = 'document.querySelector("footer [role=status]").textContent === "Ready"'
  await check(ready, 'Chưa mở được phiên')
  if (action === 'visible') {
    await check('!!document.querySelector(".assistant .link") && !!document.querySelector(".permission")', 'Mất nội dung khi ẩn chat')
  } else if (action === 'chat') {
    await check('document.querySelector("aside")?.textContent.includes("cannot undo")', 'Thiếu cảnh báo quyền CLI')
    const sidebar = (await Promise.all(contexts.map(async ctx =>
      await evaluate('!!document.querySelector("main header .sort")', ctx) && ctx))).find(Boolean)
    assert.ok(sidebar, 'Thiếu sidebar')
    const busy = active => until(active
      ? `document.querySelectorAll("article .dot.running").length === 1 &&
        !!document.querySelector('[role=list][aria-label="Antigravity"] article .dot.running')`
      : '!document.querySelector("article .dot.running")', 'Sai trạng thái tài khoản đang trò chuyện', sidebar)
    await prompt('permission')
    await check('!!document.querySelector(".permission button:enabled")', 'Thiếu quyền')
    await check('document.querySelector(".assistant")?.textContent.includes("blue boat") && !!document.querySelector(".thinking") && !!document.querySelector(".plan")', 'Không nhận đủ stream')
    await busy(true)
    await click('[data-kind=reject_once]')
    await check('!!document.querySelector(".group .failed") && ' + ready, 'Không báo lỗi trong nhóm')
    await click('.work button')
    await check('document.querySelector(".tool")?.textContent.includes("Failed") && ' + ready, 'Không từ chối được')
    await busy(false)
    await prompt('wait')
    await check('document.querySelectorAll("article.thinking").length === 2', 'Chưa chạy lượt chờ')
    await busy(true)
    await click('footer .stop')
    await check('document.querySelector(".notice")?.textContent.includes("Turn canceled.") && ' + ready, 'Không dừng được')
    await busy(false)
    await prompt('error')
    await check('document.querySelector(".error")?.textContent.includes("Usage limit") && !document.body.textContent.includes("private detail")', 'Sai thông báo lỗi')
    await prompt('read')
    await check('document.querySelector(".assistant .link")?.textContent === "sample.txt:2"', 'Thiếu kết quả đọc tệp')
    await click('.assistant .link')
  } else {
    await check('document.querySelectorAll("nav span").length === 2', 'Không đủ tab')
    if (action === 'tabs') {
      assert.ok(await evaluate('!document.querySelector("article")', frame))
      await check(`innerWidth > 0 && innerWidth <= 300 && document.querySelector("nav").scrollWidth <= innerWidth &&
        [...document.querySelectorAll("nav b")].every(b => b.textContent.startsWith("Conversation")) &&
        getComputedStyle(document.querySelector("nav")).overflowX === "auto" &&
        [document.documentElement, ...document.querySelectorAll("header, main, footer, .toolbar")]
          .every(el => el.scrollWidth <= el.clientWidth)`, 'Chat tràn ngang hoặc hai tab không vừa 300 px')
      // Queue selection and submit from the old tab in the same JS task.
      await evaluate(`(() => {const input=document.querySelector('textarea'); input.value='tab-race';
        input.dispatchEvent(new Event('input',{bubbles:true}))})()`, frame)
      await check('!!document.querySelector("footer .send:enabled")', 'Không nhập được nháp')
      await evaluate(`document.querySelector('nav span button').click();document.querySelector('footer .send').click()`, frame)
      await check('!!document.querySelector(".permission")', 'Mất lịch sử tab')
      await click('nav span:last-of-type button')
      await check('document.querySelector(".user")?.textContent.includes("tab-race") && !!document.querySelector(".assistant")', 'Mất prompt khi đổi tab')
      await click('nav span button')
      await check('!!document.querySelector(".permission")', 'Mất phiên trước reload')
    } else {
      await check('!!document.querySelector("nav span:last-of-type.active")', 'Khôi phục sai tab đang chọn')
      await check('document.querySelector(".assistant")?.textContent.includes("blue boat") && document.querySelector(".user")?.textContent.includes("Reply with")', 'Thiếu lịch sử load')
      await click('nav .active button:last-child')
      await check('document.querySelectorAll("nav span").length === 1 && !!document.querySelector(".assistant")', 'Tab thứ hai chưa load')
    }
  }
}
