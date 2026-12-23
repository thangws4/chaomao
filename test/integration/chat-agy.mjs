import assert from 'node:assert/strict'

export async function run({ contexts, evaluate, until }) {
  let frame
  for (const ctx of contexts) if (await evaluate('!!document.querySelector("footer textarea")', ctx)) frame = ctx
  assert.ok(frame, 'Thiếu khung chat Antigravity')
  const check = (expr, message) => until(expr, message, frame)
  const close = 'document.querySelectorAll(\'button[aria-label^="Close session ·"]\')'
  const has = text => 'document.body.innerText.includes(' + JSON.stringify(text) + ')'
  const prompt = async text => {
    await evaluate(`(() => {
      const input = document.querySelector('footer textarea')
      input.value = ${JSON.stringify(text)}
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })()`, frame)
    await check('!!document.querySelector("footer .send:enabled")', 'Không nhập được prompt')
    await evaluate(`document.querySelector('footer textarea').dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, key: 'Enter' }))`, frame)
  }
  await check(close + '.length === 3 && ' + has('Ready'), 'Chưa mở tab agy')
  await evaluate('document.querySelector(".more").click()', frame)
  assert.ok(await evaluate('!!document.querySelector(\'header button[aria-label="Open in terminal"]:disabled\')', frame),
    'agy phải khóa chuyển terminal')
  await evaluate('document.querySelector(".more").click()', frame)
  await prompt('agy-plan')
  await check(has('Skipped · Lint') + ' && ' + has('Reviewer') + ' && ' + has('Idle'), 'Sai plan hoặc subagent')
  // The agent has ended, so the header has no button for it.
  await evaluate('document.querySelector(".more").click()', frame)
  await check('!!document.querySelector(".show-workers")', 'Missing Subagents in the menu')
  await evaluate('document.querySelector(".show-workers").click()', frame)
  await check('!!document.querySelector(\'.node-card[data-id^="item-"]\')', 'Thiếu trợ lý trong sơ đồ')
  await evaluate('document.querySelector(\'.node-card[data-id^="item-"]\').click()', frame)
  await check('!!document.querySelector(".agent-window summary")', 'Thiếu cửa sổ của trợ lý')
  await evaluate('document.querySelector(".agent-window summary").click()', frame)
  await check(has('Review tests'), 'Thiếu nhiệm vụ trong cửa sổ trợ lý')
  await evaluate('document.querySelector(".tasks .dismiss").click()', frame)
  await prompt('agy-notice')
  await check(has('not eligible'), 'Thiếu lỗi eligibility')
  assert.equal(await evaluate(has('accounts.google.com'), frame), false)
  await prompt('agy-access')
  await check(has('Sign in from terminal'), 'Thiếu thao tác đăng nhập')
  await evaluate(close + '[2].click()', frame)
  await check(close + '.length === 2', 'Không đóng được tab agy')
}
