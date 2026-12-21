import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

export async function run({ contexts, evaluate, until, send }) {
  let frame
  for (const ctx of contexts) if (await evaluate('!!document.querySelector("footer textarea")', ctx)) frame = ctx
  assert.ok(frame, 'Thiếu chat')
  const mode = process.env.CHAT_UI_THEME
  if (!mode) {
    await evaluate('document.querySelector(".request [data-kind=reject_once]").click()', frame)
    await until('document.querySelector(".sr").textContent.includes("Đã từ chối")', 'Không đọc tin hoàn chỉnh', frame)
    await evaluate('document.querySelector(".diff button:last-child").click()', frame)
    return
  }
  await send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1120, deviceScaleFactor: 1, mobile: false })
  await wait(700)
  const theme = mode === 'contrast' ? 'high-contrast' : mode
  assert.ok(await evaluate(`document.body.classList.contains('vscode-${theme}')`, frame), 'Sai theme')
  assert.ok(await evaluate('!!document.querySelector(".request") && !!document.querySelector(".diff")', frame), 'Thiếu quyền hoặc diff')
  const clip = await evaluate(`(() => {
    const rect = document.querySelector('.part.auxiliarybar .view-agentAccounts-chatView')
      ?.closest('.pane')?.querySelector('.pane-body')?.getBoundingClientRect()
    if (!rect) return
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, scale: 1 }
  })()`)
  assert.ok(clip?.width === await evaluate('innerWidth', frame) && clip.height > 0, 'Không xác định được khung chat')
  const result = await send('Page.captureScreenshot', { format: 'png', clip })
  await writeFile(join(process.env.CHAT_UI_CAPTURE, mode + '.png'), Buffer.from(result.data, 'base64'))
  await send('Emulation.clearDeviceMetricsOverride')
}
