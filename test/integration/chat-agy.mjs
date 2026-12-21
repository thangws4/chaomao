import assert from 'node:assert/strict'

export async function run({ contexts, evaluate, until }) {
  let frame
  for (const ctx of contexts) if (await evaluate('!!document.querySelector("footer textarea")', ctx)) frame = ctx
  assert.ok(frame, 'Thiếu khung chat Antigravity')
  const check = (expr, message) => until(expr, message, frame)
  const close = 'document.querySelectorAll(\'button[aria-label^="Đóng phiên ·"]\')'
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
  await check(close + '.length === 3 && ' + has('Sẵn sàng'), 'Chưa mở tab agy')
  assert.ok(await evaluate('!!document.querySelector("button.resume:disabled")', frame), 'agy phải khóa chuyển terminal')
  await prompt('agy-plan')
  await check(has('Đã bỏ qua · Lint') + ' && ' + has('Reviewer') + ' && ' + has('Đang rảnh'), 'Sai plan hoặc subagent')
  await evaluate('document.querySelector(".tray > button").click()', frame)
  await check(has('Review tests'), 'Thiếu nhiệm vụ trong khay trợ lý')
  await evaluate('document.querySelector(".tray dialog button").click()', frame)
  await prompt('agy-notice')
  await check(has('chưa đủ điều kiện'), 'Thiếu lỗi eligibility')
  assert.equal(await evaluate(has('accounts.google.com'), frame), false)
  await prompt('agy-access')
  await check(has('Đăng nhập trong terminal'), 'Thiếu thao tác đăng nhập')
  await evaluate(close + '[2].click()', frame)
  await check(close + '.length === 2', 'Không đóng được tab agy')
}
