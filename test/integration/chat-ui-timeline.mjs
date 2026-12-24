import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'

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
  await check(idle, 'Chat has not opened')
  assert.ok(await run(`![...document.querySelectorAll('footer .toolbar button')].some(
    button => button.getAttribute('aria-label')?.includes('sample.txt'))`), 'The active file still appears in the composer')
  await click('.history')
  await check('document.querySelector("dialog[open] .record")?.textContent.includes("History")', 'Thiếu phiên trong lịch sử')
  assert.equal(await run('document.querySelectorAll(".record").length'), 1, 'Lộ phiên ngoài thư mục')
  await click('.record')
  await check('!document.querySelector("dialog[open]")', 'Chưa đóng lịch sử')
  const openMode = async () => {
    await type('/mode')
    await key('Enter')
    await check('document.querySelectorAll("#settings-list button").length === 2', 'Lộ chế độ auto')
  }
  await openMode()
  await click('#settings-list button:last-child')
  await check('document.querySelector(".mode-chip:enabled span")?.textContent === "Plan"', 'CLI chưa xác nhận chế độ Kế hoạch')
  await openMode()
  await check('document.querySelector("#settings-list [aria-selected=true] .mode-caption > span")?.textContent === "Plan"', 'Sai chế độ')
  await key('Escape')
  await click('.model')
  await check('document.querySelector("#settings-list button[title=Large]")?.textContent === "Large"', 'Thiếu mô hình')
  await click('#settings-list button[title=Large]')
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
  await check('document.querySelector(".model-name").textContent === "Large"', "Host chưa đổi mô hình")
  await prompt('ui-header')
  await check('document.querySelector(".context")?.textContent.includes("25%") && document.querySelector(".model-name").textContent === "Large"', 'Sai mô hình hoặc ngữ cảnh')
  await type('')
  await click('.attach')
  await click('#add-menu button:nth-of-type(2)')
  await check('document.querySelector("textarea").value === "@"', 'The attachment button did not open the file picker')
  await type('@sam')
  await check('document.querySelector(".picker button")?.textContent.includes("sample.txt")', 'Thiếu tệp')
  // Simulate a stale picker result for a file that no longer exists.
  await run(`window.dispatchEvent(new MessageEvent('message', { data: {
    type: 'files', tab: window.lastPatch.active, query: 'sam', files: [{ type: 'file', path: 'sample-deleted.txt' }]
  } }))`)
  await check('document.querySelector(".picker button")?.textContent.includes("sample-deleted.txt")', 'Missing stale file result')
  await key('Enter')
  await check('document.querySelector("textarea").value === "@sample-deleted.txt "', 'The text does not name the file')
  await prompt('@sample-deleted.txt keep draft')
  await check('window.lastSubmitted?.accepted === false && !document.querySelector("textarea").readOnly && ' +
    'document.querySelector("textarea").value === "@sample-deleted.txt keep draft"', 'Nháp bị khóa sau khi host từ chối')
  await type('/he')
  await check('document.querySelector(".picker button")?.textContent.includes("/help")', 'Thiếu lệnh')
  await key('Tab')
  await check('document.querySelector("textarea").value === "/help "', 'Không chèn được lệnh')
  await type('@chat')
  await check('document.querySelector(".picker button")?.textContent.includes("src/ChatPanel/index.ts")', 'Không tìm theo tên thư mục')
  await type('@sam')
  await check('document.querySelector(".picker button")?.textContent.includes("sample.txt")', 'Thiếu tệp')
  assert.deepEqual(await run('[...document.querySelectorAll(".picker button")].map(b => b.textContent.trim())'), ['sample.txt', 'sample chart.png'], 'Lộ tệp đã loại trừ')
  await key('Enter')
  await check('document.querySelector(".marks mark")?.textContent === "@sample.txt" && document.querySelector("textarea").value === "@sample.txt " && ' +
    '!document.querySelector(".chips .chip:not(.open-file)")', 'Không đính kèm được tệp')
  // The colored layer must break lines where the text box does.
  await type('@sample.txt ' + 'a long line that wraps at the edge of the box '.repeat(12))
  await check(`(() => {
    const [layer, box] = ['.marks', '.marked textarea'].map(s => document.querySelector(s))
    return layer.clientWidth === box.clientWidth && Math.abs(layer.scrollHeight - box.scrollHeight) <= 1 && box.scrollHeight > 100
  })()`, 'The names of files are not under their text')
  // The first mention moves the scrolling from the text box to its frame.
  await type('line\n'.repeat(60))
  await run('document.querySelector("textarea").scrollTop = 300')
  await wait(100)
  await type('line\n'.repeat(60) + '@sample.txt ')
  await check('Math.abs(document.querySelector(".entry.marked")?.scrollTop - 300) < 2', 'A long draft jumped to its start')
  await type('@sample.txt ')
  await run(`(() => {
    const data = new DataTransfer()
    data.items.add(new File([new Uint8Array([137,80,78,71])], 'test.png', { type: 'image/png' }))
    document.querySelector('textarea').dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true }))
  })()`)
  await check('document.querySelectorAll(".chips .chip").length === 1', 'Thiếu ảnh')
  await click('.chips .picture-open')
  await until('[...document.querySelectorAll(".tab .label-name")].some(e => /\\.png$/.test(e.textContent))', 'The image chip did not open the image')
  // Older versions of VS Code show an image in a webview, and log an error if it closes before its files have loaded.
  const loaded = async () => {
    if (await evaluate('!!document.querySelector(".image-viewer img")')) return true
    for (const ctx of contexts) if (await evaluate('!!document.body?.matches(".container.image:not(.loading)")', ctx).catch(() => false)) return true
  }
  for (let i = 0; i < 80 && !await loaded(); i++) await wait(100)
  assert.ok(await loaded(), 'The image did not load')
  // The picture covers the file that takes the inserted code later.
  await evaluate('[...document.querySelectorAll(".tab")].find(tab => tab.textContent.includes("sample.txt")).dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }))')
  await until('document.querySelector(".tab.active")?.textContent.includes("sample.txt")', 'The file did not come back to the front')
  await check('document.querySelectorAll(".chips .chip").length === 1', 'Opening the image removed it')
  await prompt('@sample.txt ui-files')
  await check('document.body.textContent.includes("Tệp và ảnh đã đến.")', 'Sai resource_link hoặc ảnh')
  await check('[...document.querySelectorAll(".user .link mark")].at(-1)?.textContent === "@sample.txt"', 'The sent message does not show the file in its text')
  await type('giữ nháp')
  await run(`[...document.querySelectorAll('.userActions > button:last-of-type')].at(-1).click()`)
  await check('!!document.querySelector(".user dialog[open]")', 'Sửa tin đã ghi đè nháp')
  await click('.user dialog[open] button')
  assert.equal(await run('document.querySelector("textarea").value'), 'giữ nháp')
  await run(`[...document.querySelectorAll('.userActions > button:last-of-type')].at(-1).click()`)
  await click('.user dialog[open] .primary')
  await check('document.activeElement.matches("textarea") && document.activeElement.value === "@sample.txt ui-files" && !!document.querySelector(".marks mark")', 'Không sửa được tin vào nháp')
  await check('!!document.querySelector(".composer > small")', 'Thiếu lời nhắc đính kèm lại')
  await type('')
  await check('!document.querySelector(".composer > small")', 'Lời nhắc còn sau khi xóa nháp')
  await prompt('ui-queue')
  await check('document.activeElement.matches(".request") && document.querySelector("footer .waiting")?.textContent.includes("2") && !document.querySelector("main .request")', 'Quyền không xếp hàng hoặc mất focus')
  for (const flag of ['repeat', 'shiftKey', 'altKey', 'isComposing']) {
    await run(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: '1', ${flag}: true, bubbles: true }))`)
  }
  // A card that has just taken the focus ignores typing for a moment.
  await wait(800)
  await key('4')
  await check('document.activeElement.matches(".request") && document.activeElement.textContent.includes("Kiểm tra C") && document.body.textContent.includes("Đã rút B.")', 'Đóng nhầm quyền khi agent rút yêu cầu')
  await wait(800)
  await key('3')
  await check('!document.querySelector(".request") && ' + idle, 'Phím từ chối không hoạt động')
  await check('document.activeElement.matches("textarea")', 'Không trả focus sau khi hết quyền')
  const settings = enabled => run(`window.dispatchEvent(new MessageEvent('message', { data: {
    type: 'settings', enterToSend: ${enabled}
  } }))`)
  await settings(false)
  await type('wait')
  await key('Enter')
  await check('document.querySelector("textarea").value === "wait"', 'Sai cấu hình Enter')
  await run(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }))`)
  await check('!!document.querySelector(".stop")', 'Ctrl+Enter không gửi')
  await settings(true)
  await type('đợi')
  await click('.enqueue')
  await check('document.querySelector(".queue li span")?.textContent === "đợi" && !document.querySelector("textarea").value', 'Thiếu hàng đợi')
  await click('.stop')
  await check('document.body.textContent.includes("The queued message was not sent.") && document.querySelector("textarea").value === "đợi" && ' + idle, 'Mất tin đang chờ')
  await prompt('ui-markdown')
  await check('document.querySelector(".code .hljs-keyword")?.textContent === "const"', 'Thiếu highlight')
  assert.ok(await run('!document.querySelector("article img, article a, article script, .code b")'), 'HTML không an toàn')
  assert.equal(await run('document.querySelector(".code pre").textContent'), 'const html = "<b>&";\n', 'Nội dung mã bị đổi')
  assert.ok(await run(`[...document.querySelectorAll(".markdown .link")].some(a => a.title === '"sample.txt":2')`), 'Sai liên kết dòng')
  // A file outside the folder opens after a question that shows its real place. A second click does not ask again.
  await prompt('ui-outside')
  const outside = '[...document.querySelectorAll("main article:last-child code .link")]'
  await check(outside + '.length === 1 && ' + outside + '[0].textContent.endsWith("/outside.txt")', 'Only the outside file that exists must be a link')
  const front = 'document.querySelector(".tab.active")?.textContent.includes("outside.txt")'
  const open = () => run(outside + '[0].click()')
  const answer = name => evaluate(`[...document.querySelectorAll(".monaco-dialog-box .monaco-button")].find(b => b.textContent === "${name}").click()`)
  await open()
  await until('document.querySelector(".monaco-dialog-box")?.innerText.includes("/outside.txt")', 'The question does not show the file')
  await answer('Cancel')
  await until('!document.querySelector(".monaco-dialog-box")', 'The question stays')
  assert.ok(!await evaluate(front), 'The file opened without permission')
  await open()
  await until('!!document.querySelector(".monaco-dialog-box")', 'A refused file must ask again')
  await answer('Open')
  await until(front, 'The outside file did not open')
  // Both files share the preview tab, so the link brings back the file that takes the inserted code later.
  const back = async () => {
    await run(`[...document.querySelectorAll(".markdown .link")].find(a => a.title === '"sample.txt":2').click()`)
    await until('document.querySelector(".tab.active")?.textContent.includes("sample.txt")', 'The file did not come back to the front')
  }
  await back()
  await open()
  await until(front, 'The outside file did not open again')
  await back()
  await run(`(() => {
    const list = document.querySelector('main')
    list.scrollTop = 0
    list.dispatchEvent(new Event('scroll'))
  })()`)
  assert.ok(await run('!document.querySelector(".jump")'), 'Cuộn lên chưa có tin mới')
  await prompt('ui-header')
  await check('!document.querySelector(".jump") && document.querySelector("main article:last-child").textContent.includes("ui-header") && ' +
    '(m => m.scrollHeight - m.clientHeight - m.scrollTop < 24)(document.querySelector("main"))', 'Gửi tin không đưa về cuối')
  await click('.code .copy')
  await click('.code .insert')
  await prompt('ui-long')
  await check('document.activeElement.matches(".request") && !!document.querySelector(".work .counts")', 'Không gộp công việc')
  // The file list closes when its heading is out of view.
  await run('document.querySelector(".work .counts").scrollIntoView({ block: "center" })')
  await wait(200)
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
}
