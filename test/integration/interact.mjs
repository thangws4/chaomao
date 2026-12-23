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
if (action === 'grant-trust') {
  const trust = `[...document.querySelectorAll('.workspace-trust-editor .monaco-button')].find(b => b.innerText.trim() === 'Trust')`
  await until('!!' + trust, 'Thiếu nút Trust')
  await evaluate(trust + '.click()')
} else if (['routing', 'routing-empty', 'routing-reload'].includes(action)) {
  try {
    await (await import('./routing-ui.mjs')).run({ action, until, contexts, evaluate, send })
    assert.equal(errors + violations, 0, 'Webview errors ' + errors + ' CSP ' + violations)
  } catch (e) {
    assert.fail(e.message + ' ' + e.stack.split('routing-ui.mjs:').at(-1).split(')')[0])
  }
} else if (action === 'editor') {
  await (await import('./editor-ui.mjs')).run({ until, contexts, evaluate, send })
  assert.equal(errors + violations, 0, 'Webview errors ' + errors + ' CSP ' + violations)
} else if (action === 'resume-palette') {
  let frame
  for (const ctx of contexts) if (await evaluate('!!document.querySelector("footer textarea")', ctx)) frame = ctx
  assert.ok(frame, 'Thiếu ô nhập chat')
  const origin = await evaluate(`(() => {
    const r = document.querySelector('.part.auxiliarybar .view-agentAccounts-chatView')
      .closest('.pane').querySelector('.pane-body').getBoundingClientRect()
    return [r.x, r.y]
  })()`)
  async function focusInput() {
    const [x, y] = await evaluate(`(() => {
      const r = document.querySelector('footer textarea').getBoundingClientRect()
      return [r.x + r.width / 2, r.y + r.height / 2]
    })()`, frame)
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent',
      { type, x: origin[0] + x, y: origin[1] + y, button: 'left', clickCount: 1 })
    await until('document.hasFocus() && document.activeElement.matches("textarea")', 'Chưa focus ô nhập chat', frame)
  }
  async function key(key, windowsVirtualKeyCode, modifiers = 0) {
    for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent',
      { type, key, code: key, modifiers, windowsVirtualKeyCode })
  }
  await focusInput()
  await key('Escape', 27, 2)
  await until(picker + '?.offsetHeight && ' + picker + '.innerText.includes("Open Chat")', 'Ctrl+Esc từ ô nhập không mở picker')
  await key('Escape', 27)
  await until('!' + picker + '?.offsetHeight', 'Picker chưa đóng')
  await focusInput()
  await key('F1', 112)
  await until(picker + '?.offsetHeight && document.activeElement.value === ">"', 'Thiếu Command Palette')
  const title = 'Open Chat in Terminal'
  await send('Input.insertText', { text: title })
  await until(picker + '?.querySelector(".monaco-list-row.focused")?.textContent.includes("' + title + '")', 'Thiếu lệnh resume')
  await enter()
} else if (action.startsWith('shortcut-')) {
  const chat = action === 'shortcut-chat'
  const icon = chat ? 'comment-discussion' : 'terminal'
  await until(`!!document.querySelector('.editor-actions .codicon-${icon}')`, 'Sai nút editor/title')
  for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent',
    { type, key: 'Escape', code: 'Escape', modifiers: 2, windowsVirtualKeyCode: 27 })
  // Hidden QuickPick widgets can still contain the previous command's title.
  await until(`${picker}?.offsetHeight && ${picker}.querySelector(".monaco-list-row.focused")?.innerText.includes("System default")`,
    'Ctrl+Esc không mở danh sách tài khoản')
  if (chat) {
    await until(picker + '?.innerText.includes("Open Chat")', 'Ctrl+Esc không mở bộ chọn chat')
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
  await until(picker + '?.innerText.includes("Account name")', 'Chưa mở InputBox')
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
      .some(b => b.textContent.includes('Remove from list only'))`, 'Thiếu xác nhận xóa')
    await evaluate(`[...document.querySelectorAll('[role="button"],button')]
      .find(b => b.textContent.includes('Remove from list only')).click()`)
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
    const label = action === 'name-chat' ? 'Open chat' : 'Open terminal'
    const row = action === 'name-terminal' ? 'article' : '[role=list][aria-label="Antigravity"] article'
    await until(`document.querySelector(${JSON.stringify(row + ' .name')})?.getAttribute('aria-label')?.startsWith('${label} ·')`,
      'Sai chế độ mở từ tên tài khoản', frame)
    const selector = action === 'button-chat' ? '.codicon-comment-discussion' : '.name'
    await evaluate(`document.querySelector(${JSON.stringify(row + ' ' + selector)}).click()`, frame)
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
