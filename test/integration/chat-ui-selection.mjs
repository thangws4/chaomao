import assert from 'node:assert/strict'

export async function run({ contexts, evaluate, until }) {
  const input = 'document.querySelector("footer textarea")'
  let frame
  for (const ctx of contexts) if (await evaluate('!!' + input, ctx)) frame = ctx
  assert.ok(frame, 'Thiếu ô nhập chat')
  await until(input + '.value === "second"', 'Vùng chọn chưa vào ô nhập', frame)
  assert.ok(await evaluate('![...document.querySelectorAll(".user")].some(e => e.innerText.includes("second"))', frame))
}
