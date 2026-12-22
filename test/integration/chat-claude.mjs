import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

export async function run({ until, picker, enter, send, contexts, evaluate }) {
  const stage = await readFile(join(process.env.HOME, 'claude-stage'), 'utf8').catch(() => '')
  if (['addAccount', 'openChat', 'remove'].includes(stage)) {
    const add = stage === 'addAccount'
    await until(picker + '?.innerText.includes("Claude")', 'Không thấy Claude')
    await send('Input.insertText', { text: add ? 'Claude System default' : 'C2' })
    await until(picker + '?.querySelector(".monaco-list-row.focused")?.textContent.includes("Claude")', 'Sai tài khoản')
    await enter()
    if (add) {
      await until('document.activeElement?.value === "System default"', 'Thiếu tên')
      await send('Input.insertText', { text: 'C2' })
      await enter()
    } else if (stage === 'remove') {
      const button = `[...document.querySelectorAll('[role="button"],button')]
        .find(b => b.textContent.includes('Remove from list only'))`
      await until('!!' + button, 'Thiếu xác nhận xóa Claude')
      await evaluate(button + '.click()')
    }
    return
  }
  let frame, sidebar
  for (const ctx of contexts) {
    if (await evaluate('!!document.querySelector("footer textarea")', ctx)) frame = ctx
    if (await evaluate('!!document.querySelector("main header .sort")', ctx)) sidebar = ctx
  }
  assert.ok(frame, 'Không thấy chat')
  if (!stage) {
    // Automatic pass by suite.cjs after the terminal handoff.
    await until('![...document.querySelectorAll("nav button")].some(b => b.ariaLabel?.startsWith("Claude · C2"))', 'Tab Claude vẫn mở', frame)
    return
  }
  assert.ok(sidebar, 'Không thấy sidebar')
  await until('[...document.querySelectorAll("nav button")].some(b => b.ariaLabel?.startsWith("Claude · C2")) && document.body.innerText.includes("Ready")',
    'Không mở được adapter Claude', frame)
  await evaluate(`(() => {
    const input = document.querySelector('textarea')
    input.value = 'hello'
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })()`, frame)
  await evaluate(`document.querySelector('textarea').dispatchEvent(new KeyboardEvent('keydown', {key:'Enter', bubbles:true}))`, frame)
  await until('document.body.innerText.includes("Claude ready") && document.body.innerText.includes("Ready")',
    'Không nhận được phản hồi từ adapter Claude', frame)
  await until(`[...document.querySelectorAll("article")].some(a => a.innerText.includes('C2') &&
    a.querySelector('.plan')?.textContent === 'pro' && a.querySelector('progress')?.value === 83)`,
  'Hạn mức Claude chưa cập nhật ở sidebar', sidebar)
  assert.equal(await evaluate('document.querySelectorAll("header progress").length', frame), 0,
    'Hạn mức bị lặp lại ở thanh chat')
}
