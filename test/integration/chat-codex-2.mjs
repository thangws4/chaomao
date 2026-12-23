import assert from 'node:assert/strict'

export async function run({ contexts, evaluate, until }) {
  let chat, sidebar
  for (const ctx of contexts) {
    if (await evaluate('!!document.querySelector("textarea") && !!document.querySelector(".account")?.ariaLabel.includes("Demo")', ctx)) chat = ctx
    if (await evaluate('!!document.querySelector("article progress")', ctx)) sidebar = ctx
  }
  assert.ok(chat && sidebar, 'Thiếu chat hoặc sidebar Codex')
  const body = 'document.body.innerText'
  const ready = body + '.includes("Ready")'
  // A new conversation starts in Auto.
  await until(ready + ' && !!document.querySelector(".mode-chip:enabled")', 'Codex chưa sẵn sàng', chat)
  await evaluate('document.querySelector(".mode-chip").click()', chat)
  await until('!!document.querySelector(\'#settings-list [title="Read-only"]\')', 'Thiếu chế độ chỉ đọc', chat)
  await evaluate('document.querySelector(\'#settings-list [title="Read-only"]\').click()', chat)
  await until(ready + ' && document.querySelector(".mode-chip span")?.textContent === "Read-only"', 'Codex chưa ở chế độ chỉ đọc', chat)
  const submit = text => evaluate(`(() => {
    const input = document.querySelector('textarea')
    input.value = ${JSON.stringify(text)}
    input.dispatchEvent(new Event('input', { bubbles: true }))
    queueMicrotask(() => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
  })()`, chat)
  await submit('codex-check')
  const always = 'document.querySelector("[data-kind=allow_always]")'
  await until('!!' + always, 'Thiếu kế hoạch hoặc quyền', chat)
  await evaluate('document.querySelector(".plan .step[aria-expanded=false]")?.click()', chat)
  await until(body + '.includes("Codex C3") && !!' + always, 'Không nhận plan và quyền từ adapter', chat)
  await evaluate(always + '.click()', chat)
  const confirm = `[...document.querySelectorAll('[role="button"],button')].find(b => b.textContent.includes('Always allow'))`
  await until('!!' + confirm, 'Thiếu xác nhận của VS Code cho execpolicy')
  await evaluate(confirm + '.click()')
  await until(ready, 'Không trả đúng quyết định execpolicy', chat)
  await until('[...document.querySelectorAll("article progress")].some(p => p.value === 43)',
    'Quota từ Codex chưa tới sidebar', sidebar)
  // One plain Enter must submit an exact slash command even with the picker open.
  await submit('/status')
  await until('[...document.querySelectorAll("article.user")].some(e => e.textContent.includes("/status"))', 'Enter chỉ hoàn thành lệnh', chat)
  await until(body + '.includes("read-only") && ' + ready, 'Không nhận /status', chat)
  assert.doesNotMatch(await evaluate(body, chat), /fake-c3|Account:|Session:/)
}
