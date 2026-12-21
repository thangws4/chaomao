import assert from 'node:assert/strict'

export async function run({ contexts, evaluate, until }) {
  let frame
  for (const ctx of contexts) if (await evaluate('!!document.querySelector("footer textarea")', ctx)) frame = ctx
  assert.ok(frame, 'Thiếu chat')
  const run = expr => evaluate(expr, frame)
  const check = (expr, reason) => until(expr, reason, frame)
  const click = selector => run(`document.querySelector('${selector}').click()`)
  const type = text => run(`(() => {
    const el = document.querySelector('textarea')
    el.focus()
    el.value = ${JSON.stringify(text)}
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
  const key = key => run(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: '${key}', bubbles: true }))`)
  const idle = '!!document.querySelector("footer .send") && !document.querySelector("textarea").readOnly'
  async function prompt(text) {
    await check(idle, 'Phiên chưa sẵn sàng')
    await type(text)
    await check('!!document.querySelector(".send:enabled")', 'Không gửi được ' + text)
    await click('.send')
  }
  await check('document.querySelector(".editor")?.textContent.includes("sample.txt:2")', 'Sai chip vùng chọn')
  await click('.history')
  await check('document.querySelector("dialog[open] .record")?.textContent.includes("History")', 'Thiếu phiên trong lịch sử')
  assert.equal(await run('document.querySelectorAll(".record").length'), 1, 'Lộ phiên ngoài thư mục')
  await click('.record')
  await check('!document.querySelector("dialog[open]")', 'Chưa đóng lịch sử')
  await run(`(() => {
    const el = document.querySelector('footer .mode')
    el.value = 'plan'
    el.dispatchEvent(new Event('change', { bubbles: true }))
  })()`)
  await check('document.querySelector("footer .mode").title.includes("Kế hoạch") && document.querySelector("footer .mode").value === "plan"', 'Sai chế độ')
  assert.equal(await run('document.querySelectorAll("footer .mode option").length'), 2, 'Lộ chế độ auto')
  await run(`(() => {
    const el = document.querySelector('.model')
    el.value = 'large'
    el.dispatchEvent(new Event('change', { bubbles: true }))
  })()`)
  await run(`window.addEventListener('message', e => {
    if (e.data.type === 'patch') {
      window.lastPatch = e.data
      for (const patch of e.data.patches) if (patch.tab === e.data.active) {
        window.readerItems ??= []
        for (const item of patch.items) window.readerItems[Number(item.id)] = item
      }
    }
    if (e.data.type === 'submitted') window.lastSubmitted = e.data
  })`)
  await check('document.querySelector(".model").title === "Large"', "Host chưa đổi mô hình")
  await prompt('ui-header')
  await check('document.querySelector(".context")?.textContent.includes("25%") && document.querySelector(".model").value === "large"', 'Sai mô hình hoặc ngữ cảnh')
  // Simulate a malformed file chip reaching the host. Rejection must release the draft.
  await run(`window.dispatchEvent(new MessageEvent('message', { data: {
    type: 'editor', tab: window.lastPatch.active, file: { type: 'file', path: '../outside' }
  } }))`)
  await click('.chip.editor')
  await prompt('keep draft')
  await check('window.lastSubmitted?.accepted === false && !document.querySelector("textarea").readOnly && ' +
    'document.querySelector("textarea").value === "keep draft"', 'Nháp bị khóa sau khi host từ chối')
  await click('.chip:not(.editor)')
  await type('/he')
  await check('document.querySelector(".picker button")?.textContent.includes("/help")', 'Thiếu lệnh')
  await key('Tab')
  await check('document.querySelector("textarea").value === "/help "', 'Không chèn được lệnh')
  await type('@chat')
  await check('document.querySelector(".picker button")?.textContent.includes("src/ChatPanel/index.ts")', 'Không tìm theo tên thư mục')
  await type('@sam')
  await check('document.querySelector(".picker button")?.textContent.includes("sample.txt")', 'Thiếu tệp')
  assert.equal(await run('document.querySelectorAll(".picker button").length'), 1, 'Lộ tệp đã loại trừ')
  await key('Enter')
  await check('!!document.querySelector(".chips .chip:not(.editor)") && !document.querySelector("textarea").value', 'Không đính kèm được tệp')
  await run(`(() => {
    const data = new DataTransfer()
    data.items.add(new File([new Uint8Array([137,80,78,71])], 'test.png', { type: 'image/png' }))
    document.querySelector('textarea').dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true }))
  })()`)
  await check('document.querySelectorAll(".chips .chip:not(.editor)").length === 2', 'Thiếu ảnh')
  await prompt('ui-files')
  await check('document.body.textContent.includes("Tệp và ảnh đã đến.")', 'Sai resource_link hoặc ảnh')
  await type('giữ nháp')
  await run(`[...document.querySelectorAll('.userActions > button:last-of-type')].at(-1).click()`)
  await check('!!document.querySelector(".user dialog[open]")', 'Sửa tin đã ghi đè nháp')
  await click('.user dialog[open] button')
  assert.equal(await run('document.querySelector("textarea").value'), 'giữ nháp')
  await run(`[...document.querySelectorAll('.userActions > button:last-of-type')].at(-1).click()`)
  await click('.user dialog[open] .primary')
  await check('document.activeElement.matches("textarea") && document.activeElement.value === "ui-files"', 'Không sửa được tin vào nháp')
  await check('!!document.querySelector(".composer > small")', 'Thiếu lời nhắc đính kèm lại')
  await type('')
  await check('!document.querySelector(".composer > small")', 'Lời nhắc còn sau khi xóa nháp')
  await prompt('ui-queue')
  await check('document.activeElement.matches(".request") && document.querySelector("footer .waiting")?.textContent.includes("2") && !document.querySelector("main .request")', 'Quyền không xếp hàng hoặc mất focus')
  for (const flag of ['repeat', 'shiftKey', 'altKey', 'isComposing']) {
    await run(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: '1', ${flag}: true, bubbles: true }))`)
  }
  await key('4')
  await check('document.activeElement.matches(".request") && document.activeElement.textContent.includes("Kiểm tra C") && document.body.textContent.includes("Đã rút B.")', 'Đóng nhầm quyền khi agent rút yêu cầu')
  await key('3')
  await check('!document.querySelector(".request") && ' + idle, 'Phím từ chối không hoạt động')
  await check('document.activeElement.matches("textarea")', 'Không trả focus sau khi hết quyền')
  const settings = enabled => run(`window.dispatchEvent(new MessageEvent('message', { data: {
    type: 'settings', enterToSend: ${enabled}, editorContext: ${enabled}
  } }))`)
  await settings(false)
  await type('wait')
  await key('Enter')
  await check('!document.querySelector(".editor") && document.querySelector("textarea").value === "wait"', 'Sai cấu hình vùng chọn hoặc Enter')
  await run(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }))`)
  await check('!!document.querySelector(".stop")', 'Ctrl+Enter không gửi')
  await settings(true)
  await type('đợi')
  await click('.enqueue')
  await check('document.querySelector("footer").textContent.includes("chờ gửi") && !document.querySelector("textarea").value', 'Thiếu hàng đợi')
  await click('.stop')
  await check('document.body.textContent.includes("Đã hủy yêu cầu đang chờ gửi") && ' + idle, 'Không hủy lượt chờ')
  await prompt('ui-markdown')
  await check('document.querySelector(".code .hljs-keyword")?.textContent === "const"', 'Thiếu highlight')
  assert.ok(await run('!document.querySelector("article img, article a, article script, .code b")'), 'HTML không an toàn')
  assert.equal(await run('document.querySelector(".code pre").textContent'), 'const html = "<b>&";\n', 'Nội dung mã bị đổi')
  assert.ok(await run(`[...document.querySelectorAll(".markdown .link")].some(a => a.title === '"sample.txt":2')`), 'Sai liên kết dòng')
  await run(`(() => {
    const list = document.querySelector('main')
    list.scrollTop = 0
    list.dispatchEvent(new Event('scroll'))
  })()`)
  assert.ok(await run('!document.querySelector(".jump")'), 'Cuộn lên chưa có tin mới')
  await prompt('ui-header')
  await check('!!document.querySelector(".jump") && document.querySelector("main article:last-child").textContent.includes("ui-header")',
    'Tin mới không xuất hiện trên trang ngắn')
  await run('document.querySelector("main").scrollTop = document.querySelector("main").scrollHeight')
  await check('!document.querySelector(".jump")', 'Cuộn tay tới cuối không bật lại tự cuộn')
  await click('.code button:first-of-type')
  await click('.code button:last-of-type')
  await prompt('ui-long')
  await check('document.activeElement.matches(".request") && !!document.querySelector(".work .counts")', 'Không gộp công việc')
  await click('.work .counts')
  await check('!!document.querySelector(".flyout:not([hidden]) button")', 'Không mở cây tệp')
  await click('.flyout:not([hidden]) button')
  await check('document.querySelector(".line.add")?.textContent.includes("Math.ceil") && document.querySelector(".diff b")?.textContent === "+2"', 'Thiếu quyền hoặc diff')
  await check('document.querySelectorAll("main article").length === 299 && !!document.querySelector(".page")', 'Danh sách không phân trang')
  await click('.page')
  await check('!!document.querySelector(".jump button") && !document.querySelector(".diff")', 'Không xem được trang cũ')
  assert.ok(await run('!!document.querySelector("footer .request") && document.activeElement.matches("main")'),
    'Thẻ quyền phụ thuộc trang tin hoặc giành lại focus')
  await click('.jump button')
  await check('!!document.querySelector(".diff") && !document.querySelector(".jump")', 'Không trở về cuối được')
  await run(`(() => {
    const patch = window.lastPatch
    // Synthetic header for a provider that has no account windows in this fake.
    const tabs = patch.tabs.map(tab => tab.id !== patch.active ? tab : { ...tab,
      header: { ...tab.header, plan: 'Pro', windows: [
        { key: 'short', label: '', windowMinutes: 300, usedPercent: 72, resetsAt: Date.now() + 7980000 },
        { key: 'long', label: '', windowMinutes: 10080, usedPercent: 40, resetsAt: Date.now() + 270000000 }
      ] } })
    window.dispatchEvent(new MessageEvent('message', { data: { ...patch, tabs, patches: [] } }))
    document.querySelector('.request').focus()
  })()`)
  await check('document.querySelector("progress")?.value === 72 && document.querySelector(".usage").textContent.includes("2g 13p")', 'Sai hạn mức tài khoản')
}
