import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

/** Runs the steps that editor.cjs asks for: check, click, type, key and shot. */
export async function run({ until, contexts, evaluate, send }) {
  const find = async selector => {
    for (let i = 0; i < 60; i++) {
      for (const ctx of contexts) if (await evaluate('!!document.querySelector(' + JSON.stringify(selector) + ')', ctx).catch(() => false)) return ctx
      await wait(100)
    }
    assert.fail('Missing page with ' + selector)
  }
  let page = await find('footer textarea')
  for (const [kind, value, reason] of JSON.parse(process.env.EDITOR_STEPS)) {
    if (kind === 'page') page = value === 'workbench' ? undefined : await find(value)
    else if (kind === 'check') {
      // The value explains a failure better than the expression.
      await until(value, reason ?? value, page).catch(async error => { throw new Error(error.message + ' · ' + await evaluate('document.body.innerText.slice(-700)', page)) })
    } else if (kind === 'click') {
      await until('!!document.querySelector(' + JSON.stringify(value) + ')', 'Missing ' + value, page)
      await evaluate('document.querySelector(' + JSON.stringify(value) + ').click()', page)
      await wait(120)
    } else if (kind === 'type') await evaluate(`(() => { const e = document.querySelector('footer textarea'); e.focus(); e.value = ${JSON.stringify(value)}
      e.setSelectionRange(e.value.length, e.value.length); e.dispatchEvent(new Event('input', { bubbles: true })) })()`, page)
    else if (kind === 'insert') await send('Input.insertText', { text: value })
    else if (kind === 'key') for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: value, code: value, windowsVirtualKeyCode: { Enter: 13, Escape: 27 }[value] })
    else if (kind === 'shot') {
      await wait(350)
      const { data } = await send('Page.captureScreenshot', { format: 'png' })
      await writeFile(join(process.env.ROUTING_CAPTURE, value + '.png'), Buffer.from(data, 'base64'))
    } else assert.fail('Unknown step ' + kind)
  }
}
