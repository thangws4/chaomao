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
if (action.startsWith('shortcut-')) {
  const chat = action === 'shortcut-chat'
  const icon = chat ? 'comment-discussion' : 'terminal'
  await until(`!!document.querySelector('.editor-actions .codicon-${icon}')`, 'Sai nút editor/title')
  for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent',
    { type, key: 'Escape', code: 'Escape', modifiers: 2, windowsVirtualKeyCode: 27 })
  // Hidden QuickPick widgets can still contain the previous command's title.
  await until(`${picker}?.offsetHeight && ${picker}.querySelector(".monaco-list-row.focused")?.innerText.includes("System default")`,
    'Ctrl+Esc không mở danh sách tài khoản')
  if (chat) {
    await until(picker + '?.innerText.includes("Mở trò chuyện")', 'Ctrl+Esc không mở bộ chọn chat')
    for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent',
      { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  } else await enter()
  await until('!' + picker + '?.offsetHeight', 'Bộ chọn tài khoản chưa đóng')
} else if (action === 'isolated') {
  await until(picker + '?.innerText.includes("Codex")', 'Chưa mở QuickPick')
  await send('Input.insertText', { text: 'Codex' })
  await until(picker + '?.querySelector(".monaco-list-row.focused")?.textContent.trim() === "Codex"',
    'Thiếu lựa chọn Codex riêng')
  await enter()
  await until(picker + '?.innerText.includes("Tên tài khoản")', 'Chưa mở InputBox')
  await send('Input.insertText', { text: 'Demo' })
  await enter()
} else if (action === 'add') {
  await until(picker + '?.innerText.includes("Codex")', 'Chưa mở QuickPick')
  await send('Input.insertText', { text: 'Codex System default' })
  await until(picker + '?.querySelector(".monaco-list-row.focused")?.textContent.includes("Codex · System default")',
    'Không thấy lựa chọn System default')
  await enter()
  await until('document.activeElement?.value === "System default"', 'Chưa mở InputBox')
  await enter()
} else if (action === 'open' || action === 'remove' || action === 'remove-chat') {
  if (action === 'remove-chat') {
    await until(picker + '?.innerText.includes("Antigravity")', 'Thiếu tài khoản chat')
    await send('Input.insertText', { text: 'System default' })
  }
  await until(picker + '?.querySelector(".monaco-list-row.focused")?.textContent.includes("System default")',
    'Không có tài khoản đã thêm')
  await enter()
  if (action.startsWith('remove')) {
    await until(`[...document.querySelectorAll('[role="button"],button')]
      .some(b => b.textContent.includes('Chỉ xóa khỏi danh sách'))`, 'Thiếu xác nhận xóa')
    await evaluate(`[...document.querySelectorAll('[role="button"],button')]
      .find(b => b.textContent.includes('Chỉ xóa khỏi danh sách')).click()`)
  }
} else if (['chat', 'tabs', 'restored', 'removed', 'hidden', 'visible', 'restricted', 'agy', 'pick-chat'].includes(action) || /^chat-(claude|codex|agy|ui)[\w.-]*\.mjs$/.test(action)) {
  const entry = action.endsWith('.mjs') ? action : 'chatInteract.mjs'
  await (await import('./' + entry)).run({ action, until, enter, picker, contexts, evaluate, send })
  assert.equal(errors + violations, 0, 'Webview errors ' + errors + ' CSP ' + violations)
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
  } else if (['name-terminal', 'name-chat', 'button-chat'].includes(action)) {
    const label = action === 'name-chat' ? 'Mở trò chuyện' : 'Mở terminal'
    const row = action === 'name-terminal' ? 'article' : 'article:has(.antigravity)'
    await until(`document.querySelector('${row} .name')?.getAttribute('aria-label')?.startsWith('${label} ·')`,
      'Sai chế độ mở từ tên tài khoản', frame)
    const selector = action === 'button-chat' ? '.codicon-comment-discussion' : '.name'
    await evaluate(`document.querySelector('${row} ${selector}').click()`, frame)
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
