import assert from 'node:assert/strict'

export async function run({ contexts, evaluate, until }) {
  const input = 'document.querySelector("footer textarea")'
  let frame
  for (const ctx of contexts) if (await evaluate('!!' + input, ctx)) frame = ctx
  assert.ok(frame, 'Thiếu ô nhập chat')
  await until('[...document.querySelectorAll(".chips .chip:not(.open-file)")].some(e => e.textContent.includes("sample.txt:2"))', 'Vùng chọn chưa được đính kèm', frame)
  assert.equal(await evaluate(input + '.value', frame), '')
  assert.ok(await evaluate('![...document.querySelectorAll(".user")].some(e => e.innerText.includes("second"))', frame))
}
