import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { resizeChat } from './reader.mjs'

export async function run({ action, until, contexts, evaluate, send }) {
  let frame
  for (const ctx of contexts) if (await evaluate('!!document.querySelector("footer textarea")', ctx)) frame = ctx
  assert.ok(frame, 'Không thấy Agent Chat')
  const read = expr => evaluate(expr, frame)
  const check = (expr, reason) => until(expr, reason, frame)
  const events = async () => (await readFile(process.env.FAKE_ROUTING, 'utf8')).trim().split('\n').map(line => JSON.parse(line))
  const ready = '!!document.querySelector(".model:enabled")'
  await check(ready, 'Chưa sẵn sàng')
  const click = async selector => {
    await check('!!document.querySelector(' + JSON.stringify(selector) + ')', 'Thiếu ' + selector)
    await read('document.querySelector(' + JSON.stringify(selector) + ').click()')
    await wait(90)
  }
  const key = async (key, code, modifiers = 0) => {
    for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: code, modifiers })
  }
  const type = async (text, selector = 'footer textarea') => {
    await read('document.querySelector(' + JSON.stringify(selector) + ').select()')
    await send('Input.insertText', { text })
    await check('document.querySelector(' + JSON.stringify(selector) + ').value === ' + JSON.stringify(text), 'Không nhập được ' + text)
  }
  const prompt = async text => {
    await type(text)
    await click('footer .send:enabled')
    await check(ready + ' && !document.querySelector("footer textarea").value', 'Chưa gửi ' + text)
  }
  const capture = async (name, reveal) => {
    for (const width of [320, 480]) {
      const clip = await resizeChat({ evaluate, send }, frame, width)
      await reveal?.()
      assert.ok(await read('[...document.querySelectorAll("header,main,footer,dialog[open],.routes,.picker,.effort-control,.model-effort,.model-name")].every(e => e.scrollWidth <= e.clientWidth)'), 'Tràn ngang ' + name)
      const result = await send('Page.captureScreenshot', { format: 'png', clip })
      await writeFile(join(process.env.ROUTING_CAPTURE, width + '-' + name + '.png'), Buffer.from(result.data, 'base64'))
    }
  }
  if (action === 'routing-empty') {
    await check('document.querySelector("nav span:nth-child(2)")?.classList.contains("active") && !!document.querySelector("main.welcome h1")', 'The new tab was not empty')
    await click('nav span:first-child button[aria-pressed]')
    await check('document.querySelector("nav span:first-child").classList.contains("active")', 'The existing conversation did not become active')
    return
  }
  if (action === 'routing-reload') {
    await check('document.querySelectorAll(".loadSegment").length === 3', 'Chưa khôi phục đủ đoạn')
    await click('article.notice:nth-of-type(3) .loadSegment')
    await check('document.querySelectorAll(".loadSegment").length === 2 && document.querySelectorAll(".assistant").length >= 2', 'Không nạp đoạn cũ')
    await click('.workers')
    await check('document.querySelectorAll(".job").length === 3', 'Mất nhánh sau reload')
    const records = await events()
    assert.equal(records.filter(e => e.method === 'session/prompt').length, 9)
    const afterLastPrompt = records.slice(records.findLastIndex(e => e.method === 'session/prompt') + 1)
    assert.equal(afterLastPrompt.filter(e => e.method === 'session/new' && e.provider === 'claude').length, 2,
      'Expected one empty Claude tab before reload and one fresh session for it after reload')
    for (const call of records.filter(e => e.method === 'session/load')) {
      const prior = records.find(e => e.sessionId === call.load)
      assert.equal(call.provider, prior.provider)
      assert.ok(prior.tools || prior.provider === 'antigravity')
    }
    assert.ok(records.some(e => e.method === 'session/load' && e.provider === 'codex'))
    await click('.tasks .dismiss')
    await click('nav span:nth-child(2) button[aria-pressed]')
    await check(ready + ' && !!document.querySelector("main.welcome h1") && !document.querySelector("main .error")' +
      ' && document.querySelector("footer .mode-chip").textContent.trim() === "Auto"', 'Empty tab did not reopen in Auto')
    return
  }
  await send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 990, deviceScaleFactor: 1, mobile: false })
  await wait(500)
  await capture('header')
  const option = n => `#settings-list #option-${n - 1}`
  const names = selector => read(`[...document.querySelectorAll(${JSON.stringify(selector)})].map(x => x.textContent.trim())`)
  const modelOptions = '#settings-list [role=option]'
  const recent = '#settings-list [aria-label="Recent"] [role=option]'
  const modelSearch = '.catalog [role=combobox]'
  const searchFocused = `document.activeElement.matches(${JSON.stringify(modelSearch)})`
  const noEffort = '!document.querySelector(".effort-control")'
  const openModel = async () => {
    await check(noEffort, 'Effort leaked outside Model')
    await click('footer .model')
    await check(searchFocused, 'Model search did not receive focus')
  }
  const openMode = async () => {
    await check(ready, 'Phiên chưa sẵn sàng để đổi chế độ')
    await click('footer .mode-chip')
    await check('document.activeElement.matches(".mode-picker [role=listbox]")', 'Bộ chọn quyền chưa nhận focus')
    assert.ok(await read(noEffort), 'Effort appeared in Mode')
  }
  const selectedMode = label => check('document.querySelector("#settings-list [aria-selected=true] .mode-caption > span")?.textContent === ' +
    JSON.stringify(label), 'Sai chế độ đã xác nhận')
  const modePicker = async (expected, elevated, onSelected) => {
    await openMode()
    assert.deepEqual(await names('#settings-list .mode-caption > span'), expected, 'Sai danh sách mode')
    assert.equal((await names('#settings-list .mode-caption small')).filter(Boolean).length, expected.length, 'Thiếu mô tả quyền')
    await click(option(elevated))
    const approve = `[...document.querySelectorAll('[role="button"],button')].find(b => b.textContent.trim() === 'Change mode')`
    await until('!!' + approve, 'Thiếu xác nhận đổi quyền của VS Code')
    await evaluate(approve + '.click()')
    await openMode()
    await selectedMode(expected[elevated - 1])
    if (onSelected) {
      await key('Escape', 27)
      return onSelected()
    }
    await click(option(1))
    await openMode()
    await selectedMode(expected[0])
    await key('Escape', 27)
  }
  const slider = 'document.querySelector(\'.catalog input[type="range"][aria-label="Effort"]\')'
  const sliderFocused = `document.activeElement === ${slider}`
  const effortBadge = label => `document.querySelector("footer .model-effort")?.textContent === ${JSON.stringify(label)}`
  const effortIs = (label, index) => ready + ` && ${effortBadge(label)} && ${slider}?.valueAsNumber === ${index} &&
    ${slider}.getAttribute("aria-valuetext") === ${JSON.stringify(label)} &&
    document.querySelector(".effort-reading strong")?.textContent === ${JSON.stringify(label)}`
  const captureModel = (name, label, index) => capture(name, async () => {
    if (!await read('!!document.querySelector(".catalog")')) await openModel()
    await check(effortIs(label, index), 'Model did not show acknowledged Effort · ' + name)
  })
  const closeModel = async () => {
    await key('Escape', 27)
    await check('document.activeElement.matches("footer textarea") && !document.querySelector(".catalog") && ' +
      noEffort, 'Escape did not dismiss Model and restore the draft focus')
  }
  const pointerEffort = async (provider, index, max) => {
    const clip = await resizeChat({ evaluate, send }, frame, 320)
    await openModel()
    await check(`${slider}?.max === "${max}" && ${slider}.getAttribute('aria-disabled') === 'false'`, 'Wrong effort range · ' + provider)
    const { from, to, y, before, visible } = await read(`(() => {
      const input = ${slider}
      const r = input.getBoundingClientRect()
      const x = i => r.x + 7 + (r.width - 14) * i / Number(input.max)
      return { from: x(input.valueAsNumber), to: x(${index}), y: r.y + r.height / 2,
        before: input.getAttribute("aria-valuetext"),
        visible: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight }
    })()`)
    assert.ok(visible, 'Effort was clipped · ' + provider)
    const mouse = (type, x, buttons) => send('Input.dispatchMouseEvent', {
      type, x: clip.x + x, y: clip.y + y, button: 'left', buttons, clickCount: 1
    })
    await mouse('mousePressed', provider === 'claude' ? from : to, 1)
    if (provider === 'claude') await mouse('mouseMoved', to, 1)
    assert.equal(await read(`${slider}.getAttribute("aria-valuetext")`), before, 'Effort changed before pointer release')
    await mouse('mouseReleased', to, 0)
    await check(effortIs('High', index) + ' && ' + sliderFocused, 'Effort did not update in the open Model picker · ' + provider)
  }
  const rejectEffort = async index => {
    const notices = `[...document.querySelectorAll("main .notice")].filter(e =>
      e.textContent.includes("The current level is unchanged.")).length`
    const before = await read(notices)
    await key('ArrowDown', 40)
    await check(`${notices} > ${before} && ${effortIs('High', index)} && ${sliderFocused}`,
      'Rejected Effort did not preserve the last confirmed value and focus')
  }
  await type('Keep this draft')
  await key('Tab', 9, 8)
  await check('document.activeElement.matches(".mode-picker [role=listbox]")', 'Shift+Tab không mở bộ chọn quyền')
  await selectedMode('Auto')
  assert.ok(await read(noEffort), 'Shift+Tab Mode exposed Effort')
  await key('Escape', 27)
  await check('document.activeElement.matches("footer textarea") && document.activeElement.value === "Keep this draft"',
    'Thoát bộ chọn làm mất focus hoặc bản nháp')
  await send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 420, deviceScaleFactor: 1, mobile: false })
  await check('innerHeight <= 420', 'Short chat viewport did not resize')
  await pointerEffort('claude', 3, 5)
  await key('Tab', 9, 8)
  await check(searchFocused, 'Shift+Tab did not return to Model search')
  await key('Tab', 9)
  await check(sliderFocused, 'Tab did not focus Effort in Model')
  await rejectEffort(3)
  await captureModel('effort-claude', 'High', 3)
  await closeModel()
  assert.ok(await read(effortBadge('High')), 'Effort disappeared from the Model button when the picker closed')
  assert.equal(await read('document.querySelector("footer textarea").value'), 'Keep this draft')
  await send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 990, deviceScaleFactor: 1, mobile: false })
  await check('innerHeight > 420', 'Chat viewport did not restore')
  await modePicker(['Manual', 'Accept edits', 'Plan', 'Auto'], 2)
  await modePicker(['Manual', 'Accept edits', 'Plan', 'Auto'], 4, async () => {
    await openMode()
    await capture('mode-claude')
    await key('Escape', 27)
    await openModel()
    assert.deepEqual(await names(recent), ['Small'])
    assert.deepEqual(await names(modelOptions), ['Small', 'Large', 'Auto-compatible'])
    await captureModel('model-claude', 'High', 3)
    await type(' không tồn tại ', modelSearch)
    assert.deepEqual(await names(modelOptions), [])
    await key('Enter', 13)
    assert.ok(await read(searchFocused))
    await type(' lar ', modelSearch)
    assert.deepEqual(await names(modelOptions), ['Large'])
    await key('Enter', 13)
    await check(ready + ' && !document.querySelector(".catalog") && ' + noEffort +
      ' && document.querySelector(".model-name").textContent === "Large" && !document.querySelector(".model-effort")',
      'Model did not confirm Large and clear the unsupported Effort badge')
    await click('footer .slash')
    await click('#suggestions [aria-label^="/mode ·"]')
    await selectedMode('Manual')
    await key('Escape', 27)
    assert.equal(await read('document.querySelector("footer textarea").value'), 'Keep this draft')
    assert.equal(await read('document.querySelectorAll("nav span").length'), 1)
    await check('document.querySelector("main").textContent.includes("Switched to Manual.")', 'Thiếu thông báo chuyển mode')
    assert.equal(await read('document.querySelector("main").textContent.includes("using Accept edits instead")'), false,
      'Cảnh báo không khớp với chế độ Hỏi trước')
    await capture('claude-auto-fallback')
    await click('footer .slash')
    await click('#suggestions [aria-label^="/model ·"]')
    await check(searchFocused, 'The /model command did not open Model search')
    assert.ok(await read(noEffort), 'Effort appeared for an unsupported model')
    assert.deepEqual(await names(recent), ['Large', 'Small'])
    assert.ok(await read('document.querySelector("#option-0").getAttribute("aria-selected") === "true"'))
    await key('ArrowDown', 40)
    await key('Enter', 13)
    await check(ready + ' && !document.querySelector(".catalog") && ' + noEffort +
      ' && document.querySelector(".model-name").textContent === "Small" && !!document.querySelector(".model-effort")',
      'Returning to a supported model did not restore the Effort badge')
    assert.equal(await read('document.querySelector("footer textarea").value'), 'Keep this draft')
  })
  await click('.history')
  await check('!!document.querySelector("dialog[open] .record")', 'Không mở lịch sử')
  await click('dialog[open] .record')
  await click('footer .slash')
  await check('!!document.querySelector("#suggestions")', 'Thiếu lệnh chat')
  await key('Escape', 27)
  const draft = 'document.querySelector("footer textarea").value'
  const add = async n => {
    await click('footer .attach')
    await check('document.querySelector("#add-menu").matches(":popover-open")', 'The add menu did not open')
    if (n === 2) await capture('add-menu')
    assert.deepEqual(await names('#add-menu button'), ['Attach file', 'Mention file', 'Write in an editor', 'Dictate', 'Browse the web'])
    await click(`#add-menu button:nth-child(${n})`)
    assert.equal(await read('document.querySelector("#add-menu").matches(":popover-open")'), false, 'The add menu stayed open')
  }
  await type('Read')
  await add(2)
  await check(draft + ' === "Read @" && !!document.querySelector("#suggestions")', 'Mention file did not open the file list')
  await key('Escape', 27)
  await type('Read')
  const sessions = (await events()).filter(e => /session.(new|load)/.test(e.method)).length
  await add(5)
  await check(draft + ' === "Read @browser " && document.activeElement.matches("footer textarea")', 'Browse the web lost the draft')
  for (let i = 0; i < 50 && (await events()).filter(e => /session.(new|load)/.test(e.method)).length === sessions; i++) await wait(100)
  assert.equal((await events()).filter(e => /session.(new|load)/.test(e.method)).length, sessions + 1, 'Browse the web did not open the session again')
  await check(ready, 'The session was not ready after Browse the web')
  await prompt('Tạm chờ')
  assert.ok(await read('!document.querySelector(".error .link")'))
  await prompt('Kiểm tra hạn mức')
  await type('Đọc nhật ký')
  await capture('quota')
  await click('.error .link')
  await capture('accounts')
  await click('.accounts section:first-of-type .record:enabled')
  await check('document.querySelector(".routes .account").ariaLabel.includes("Personal")', 'Không đổi tài khoản')
  await check('document.querySelector(".mode-chip:enabled span")?.textContent === "Manual"', 'Claude switch elevated the new segment')
  assert.equal(await read('document.querySelector("footer textarea").value'), 'Đọc nhật ký')
  await click('header .transfer')
  await type('Đọc phần nhật ký mới nhất.', '.handoff textarea')
  await capture('handoff')
  await click('.confirm')
  await click('footer .send')
  await check('!!document.querySelector(".assistant") && ' + ready, 'Thiếu câu trả lời')
  await click('header .account')
  await click('.accounts section:nth-of-type(2) .record')
  await check('document.querySelector(".routes .account").ariaLabel.includes("Project")', 'Không đổi được provider')
  await check('document.querySelector(".mode-chip:enabled span")?.textContent === "Read-only"', 'Codex switch elevated the new segment')
  assert.equal(await read('document.querySelectorAll("nav span").length'), 1)
  // With a draft, Send is the next control after the model.
  await type('Keep this draft')
  await pointerEffort('codex', 2, 6)
  assert.deepEqual(await names(recent), ['Small'], 'Lịch sử model Claude không thuộc Codex')
  assert.deepEqual(await names(modelOptions), ['Small', 'Large'])
  await rejectEffort(2)
  await key('Tab', 9)
  await check('document.activeElement.matches("footer .send") && ' + noEffort, 'Leaving Model did not dismiss Effort')
  await captureModel('effort-codex', 'High', 2)
  await closeModel()
  await modePicker(['Read-only', 'Workspace access', 'Auto'], 2)
  await prompt('Tách việc')
  await click('.workers')
  // The read-only Codex task needs no approval.
  await check('document.querySelectorAll(".proposal").length === 2 && document.querySelectorAll(".job").length === 1', 'Sai số đề xuất MCP')
  await check('(p => p.querySelector("select").selectedOptions[0].text.startsWith("Claude") && p.querySelector(".task-model").value === "large" &&' +
    ' p.querySelector(".task-effort").value === "high" && p.querySelector(".approve").disabled)(document.querySelector(".proposal"))',
  'The choice of the main agent is missing, or it can edit files without consent')
  await capture('proposals')
  const box = `(el => {
    const text = document.createRange(); text.selectNodeContents(el.nextElementSibling)
    const box = el.getBoundingClientRect(), line = text.getClientRects()[0]
    return box.width === box.height && Math.abs(box.y + box.height / 2 - line.y - line.height / 2) <= 1.5
  })(document.querySelector(".report input"))`
  await capture('report', async () => {
    await read('document.querySelector(".report input").focus({ focusVisible: true })')
    await check(box, 'The checkbox is stretched or off its first line')
  })
  await click('.proposal .toolbar button')
  await check('document.querySelectorAll(".proposal").length === 1', 'Không từ chối được')
  const choose = async n => {
    await read('document.querySelector(".proposal select").focus()')
    for (let i = 0; i < n; i++) await key('ArrowDown', 40)
    await wait(150)
  }
  await type('Kiểm tra quyền riêng', '.proposal input')
  await choose(2)
  await click('.proposal input[type=checkbox]')
  // Two clicks before the first host patch exercise duplicate approval.
  await read('document.querySelector(".proposal .approve:enabled").click();document.querySelector(".proposal .approve:enabled")?.click()')
  await check('!document.querySelector(".proposal")', 'Duyệt trùng')
  await check('document.querySelectorAll(".job").length === 2 && document.querySelector(".job .permission") && document.querySelector(".job .running")', 'Không chạy song song')
  await check('[...document.querySelectorAll(".job")].some(el => el.innerText.includes("Đọc kết quả") && el.innerText.includes("High"))', 'The approved effort was not applied')
  await capture('workers')
  await click('.job[title*=riêng]')
  await check('document.querySelector(".agent-window")?.innerText.includes("Personal")', 'The agent window does not name the account')
  await capture('agent-window')
  await click('.agent-window .open-branch')
  await check('document.querySelector(".request")?.innerText.includes("Personal")', 'Sai quyền worker')
  await capture('permission')
  await click('[data-kind=reject_once]')
  await check('!document.querySelector(".request")', 'Quyền chưa đóng')
  await click('.back')
  await click('.workers')
  await click('.job.running[title*=Đọc]')
  await click('.agent-window .stop')
  await check('document.querySelector(".tasks").innerText.includes("Canceled")', 'Sai hủy')
  await click('.dismiss')
  await check('!document.querySelector(".tasks")', 'Chưa đóng bảng việc')
  await click('.more')
  // Canceled is displayed before the writer process releases its shutdown lock.
  await check('!!document.querySelector(\'header .menu button[aria-label="Open in terminal"]:enabled\')',
    'Worker has not released the write lock')
  await click('.more')
  await prompt('Đọc nhật ký')
  const prompts = (await events()).filter(e => e.method === 'session/prompt')
  assert.equal(prompts.length, 7)
  assert.equal(prompts.filter(e => e.text.includes('nhật ký mới nhất')).length, 1)
  assert.equal(prompts.filter(e => !e.tools).length, 2)
  for (const call of prompts.filter(e => !e.tools)) assert.equal(call.mode, call.provider === 'codex' ? 'read-only' : 'default')
  assert.equal(prompts.at(-1).text, 'Đọc nhật ký')
  const created = (await events()).filter(e => e.method === 'session/new')
  // The empty conversation opened again with the browser and the same account.
  assert.equal(created.splice(1, 1)[0].claude, created[0].claude)
  assert.equal(created.length, 5)
  assert.notEqual(created[0].claude, created[1].claude)
  assert.ok(created.some(e => !e.tools && e.claude === created[1].claude && !e.codex))
  assert.ok(created.some(e => !e.tools && e.codex === created[2].codex && !e.claude))
  await type('/new')
  await key('Enter', 13)
  await check('document.querySelectorAll("nav span").length === 2 && document.querySelector(".mode-chip:enabled span")?.textContent === "Auto"',
    'A new Codex primary did not start in Auto')
  await capture('codex-auto')
  await click('nav .active button:last-child')
  await check('document.querySelectorAll("nav span").length === 1 && document.querySelector(".mode-chip:enabled span")?.textContent === "Read-only"',
    'Opening a new Codex primary changed the prior conversation')
  await click('header .transfer')
  await type('Bỏ khi đổi đích', '.handoff textarea')
  await click('.confirm')
  await click('header .account')
  await click('.accounts section:nth-of-type(3) .record')
  await check('document.querySelector(".routes .account").ariaLabel.includes("Default") && ' + ready, 'Không mở được agy')
  assert.equal(await read('document.querySelector(".mode-chip span").textContent'), 'Manual')
  assert.ok(await read('!document.querySelector("footer .transfer")'))
  assert.ok(await read(noEffort), 'Antigravity Effort leaked outside Model')
  await type('/model')
  await key('Enter', 13)
  await check(`${searchFocused} && ${slider}?.max === "3" && ${effortIs('High', 2)}`, 'Wrong Antigravity effort in /model')
  await key('Tab', 9)
  await check(sliderFocused, 'Tab did not focus Antigravity Effort')
  await rejectEffort(2)
  await key('Home', 36)
  await check(effortIs('Low', 0) + ' && ' + sliderFocused, 'Home did not select the lowest Antigravity effort')
  await key('End', 35)
  await check(effortIs('Extra', 3) + ' && ' + sliderFocused, 'End did not select the highest Antigravity effort')
  await captureModel('effort-agy', 'Extra', 3)
  await closeModel()
  await modePicker(['Manual', 'Accept edits', 'Plan'], 2)
  await click('.workers')
  await check('document.querySelector(".tasks").innerText.includes("cannot propose tasks")', 'Sai capability agy')
  await click('.manual')
  await click('.proposal .toolbar button')
  await click('.dismiss')
  await prompt('Đọc nhật ký')
  const last = (await events()).at(-1)
  assert.equal(last.provider, 'antigravity')
  assert.equal(last.tools, false)
  assert.equal(last.text, 'Đọc nhật ký')
  await click('.workers')
  await click('.manual')
  await type('Kết quả đọc', '.proposal input')
  await type('Đọc nhật ký', '.proposal textarea')
  await choose(3)
  await click('.proposal .approve:enabled')
  await check('!!document.querySelector(".job.completed[title*=đọc]")', 'Không chạy tác vụ đọc')
  await click('.job.completed[title*=đọc]')
  await click('.agent-window .open-branch')
  await click('footer .transfer')
  await check('document.querySelector(".handoff textarea")?.value === "Đã kiểm tra nhật ký."', 'Sai kết quả nhánh')
  await click('.confirm')
  await check('!!document.querySelector("footer .transfer")', 'Thiếu bản nháp chuyển giao')
  assert.equal((await events()).filter(e => e.method === 'session/prompt').length, 9)
}
