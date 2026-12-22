import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { resizeChat } from './reader.mjs'

/** Commands, plans and plugins of a Claude conversation. */
export async function run({ contexts, evaluate, until, send }) {
  let frame
  for (const ctx of contexts) if (await evaluate('!!document.querySelector("footer textarea")', ctx)) frame = ctx
  assert.ok(frame, 'The chat is missing')
  const read = expr => evaluate(expr, frame)
  const check = (expr, reason) => until(expr, reason, frame)
  const ready = '!!document.querySelector(".model:enabled") && !document.querySelector("footer .stop")'
  const find = selector => 'document.querySelector(' + JSON.stringify(selector) + ')'
  const click = async selector => {
    await check('!!' + find(selector), 'Missing ' + selector)
    await read(find(selector) + '.click()')
    await wait(90)
  }
  const type = async (text, selector = 'footer textarea', on = frame) => {
    await evaluate(find(selector) + '.focus(); ' + find(selector) + '.select()', on)
    await evaluate(`(() => { const e = ${find(selector)}; e.value = ${JSON.stringify(text)}; e.dispatchEvent(new Event('input', { bubbles: true })) })()`, on)
    await wait(60)
  }
  const submit = async text => { await type(text); await click('footer .send:enabled') }
  const shot = async (name, clip) => {
    await wait(200)
    const result = await send('Page.captureScreenshot', { format: 'png', ...(clip && { clip }) })
    await writeFile(join(process.env.ROUTING_CAPTURE, name + '.png'), Buffer.from(result.data, 'base64'))
  }
  const capture = async name => {
    for (const width of [320, 480]) {
      const clip = await resizeChat({ evaluate, send }, frame, width)
      assert.deepEqual(await read('[...document.querySelectorAll("header,main,footer,dialog[open],.request,.options,.plugin,.terminal")].filter(e => e.scrollWidth > e.clientWidth).map(e => e.className || e.tagName)'), [], 'Overflow in ' + name)
      await shot(width + '-' + name, clip)
    }
  }
  await send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 990, deviceScaleFactor: 1, mobile: false })
  await check(ready + ' && document.querySelector(".routes").innerText.includes("Work")', 'The Claude tab is not ready')

  // A command names its purpose, shows its text as code, and takes other instructions.
  await submit('claude-command')
  await check('!!document.querySelector(".request .command")', 'No command to approve')
  assert.equal(await read('document.querySelector(".request strong").textContent'), 'Run this command?')
  assert.ok(await read('document.querySelector(".request .about").textContent === "Run the test suite" && document.querySelector(".request .command").textContent.startsWith("npm test")'))
  assert.deepEqual(await read('[...document.querySelectorAll(".request .options > button")].map(b => b.innerText.replace(/\\s+/g, " ").trim())'),
    ['1 Allow', "2 Always allow Yes, and don't ask again for npm test commands", '3 Deny'])
  assert.ok(await read('document.activeElement.matches(".request")'), 'The request is not focused')
  await capture('claude-command')
  await type('Only run the shipping tests', '.instead input')
  await click('.instead .primary')
  await check(ready + ' && [...document.querySelectorAll("article.user")].at(-1).textContent.includes("Only run the shipping tests")', 'The instruction was not sent')
  await submit('claude-command')
  await click('.request [data-kind=allow_once]')
  await check(ready + ' && document.querySelector("main article:last-child").textContent.includes("All 5 tests pass.")', 'The command did not finish')
  await read('[...document.querySelectorAll("article.group .summary")].at(-1).click()')
  await check('!!document.querySelector(".terminal .more-lines")', 'The latest command does not show its output')
  assert.ok(await read('document.querySelector(".steps .target.about").textContent === "Run the test suite" && document.querySelector(".more-lines").textContent === "3 more lines"'))
  await capture('claude-terminal')
  await click('.terminal .open-output')
  await until('[...document.querySelectorAll(".tabs-container .tab")].some(tab => tab.textContent.includes("Command output"))', 'The output did not open in the editor')

  await submit('ui-permission-diff')
  await click('.request [data-kind=allow_once]')
  await check(ready + ' && document.querySelector(".session-changes .counts")?.textContent.replace(/\\s/g, "") === "+2−1"', 'The header does not count the changes')
  assert.ok(await read('document.querySelector("nav .active b").textContent === "claude-command"'), 'The tab is not named after its first message')

  // Menus and choosers close with a click anywhere else.
  const clip = await resizeChat({ evaluate, send }, frame, 480)
  const press = async (x, y) => {
    for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: clip.x + x, y: clip.y + y, button: 'left', clickCount: 1 })
    await wait(150)
  }
  for (const [open, shown] of [['.more', '.menu'], ['header .account', '.accounts[open]'], ['.workers', '.tasks[open]'], ['.mode-chip', '.mode-picker'], ['.model', '.catalog']]) {
    await click(open)
    await check('!!document.querySelector("' + shown + '")', 'Missing ' + shown)
    if (open === '.more') await shot('480-chat-menu', clip)
    await press(6, 130)
    assert.ok(await read('!document.querySelector("' + shown + '")'), 'A click elsewhere left ' + shown + ' open')
  }

  // A bookmark leads back to its response.
  await read('[...document.querySelectorAll(".reply .bookmark")].at(-2).click()')
  await check('document.querySelector(".routes .bookmarks b")?.textContent === "1" && document.querySelectorAll(".reply [aria-pressed=true]").length === 1', 'The response was not marked')
  await click('.routes .bookmarks')
  await check('document.querySelectorAll(".bookmark-list li").length === 1', 'The bookmark is not listed')
  await capture('bookmarks')
  await click('.bookmark-go')
  await check('!document.querySelector(".bookmark-list") && document.activeElement.matches("article.assistant")', 'The bookmark did not lead to its response')
  await capture('bookmark-reply')
  const wide = await evaluate('document.querySelector(".part.auxiliarybar").offsetWidth')
  await click('.more')
  await click('.expand')
  await until('document.querySelector(".part.auxiliarybar").offsetWidth > ' + (wide + 300), 'The chat was not maximized')
  await shot('expanded')
  await click('.more')
  await click('.expand')
  await until('document.querySelector(".part.auxiliarybar").offsetWidth === ' + wide, 'The chat was not restored')

  // Settings stay open while the agent answers.
  await submit('wait-steer')
  await check('!!document.querySelector("footer .stop") && !!document.querySelector(".model:enabled") && !!document.querySelector(".mode-chip:enabled")', 'The settings are locked during a turn')
  await click('.mode-chip')
  await click('#settings-list [aria-label^="Plan"], #settings-list #option-2')
  await check('document.querySelector(".mode-chip span").textContent === "Plan" && !!document.querySelector("footer .stop")', 'The mode did not change during the turn')
  await type('go on')
  await click('.send-now')
  await check(ready, 'The turn did not end')

  // The plan opens beside the chat and takes comments.
  await submit('claude-plan')
  await check('document.querySelector(".plan-request strong")?.textContent === "Accept this plan?"', 'No plan to accept')
  let plan
  for (let i = 0; i < 60 && !plan; i++) {
    for (const ctx of contexts) if (await evaluate('!!document.body?.matches(".plan-page") && !!document.querySelector(".markdown ol")', ctx).catch(() => false)) plan = ctx
    await wait(100)
  }
  assert.ok(plan, 'The plan did not open in the editor')
  assert.deepEqual(await read('[...document.querySelectorAll(".request .options > button")].map(b => b.innerText.replace(/\\s+/g, " ").trim())'),
    ['1 Yes, and use auto mode', '2 Yes, manually approve edits', '3 No, keep planning'])
  await capture('claude-plan')
  const select = text => evaluate(`(() => {
    const walker = document.createTreeWalker(document.querySelector('.markdown'), NodeFilter.SHOW_TEXT)
    for (let node; node = walker.nextNode();) {
      const at = node.data.indexOf(${JSON.stringify(text)})
      if (at < 0) continue
      const range = document.createRange()
      range.setStart(node, at)
      range.setEnd(node, at + ${text.length})
      getSelection().removeAllRanges()
      getSelection().addRange(range)
      node.parentElement.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
      return true
    }
  })()`, plan)
  assert.ok(await select('never below zero'))
  await until('document.querySelector(".comment-box q")?.textContent === "never below zero"', 'No comment box', plan)
  await type('Keep the leftover balance on the card', '.comment-box textarea', plan)
  await shot('claude-plan-comment')
  await evaluate('document.querySelector(".comment-box .primary").click()', plan)
  await check('document.querySelector(".plan-request strong").textContent === "Send 1 comment?" && document.querySelector(".plan-request .comments").innerText.includes("Keep the leftover balance")', 'The comment did not reach the chat')
  assert.equal(await evaluate('CSS.highlights.get("plan-comments").size', plan), 1)
  await capture('claude-plan-comments')
  await click('.instead .primary')
  await check('!document.querySelector(".request") && ' + ready + ' && [...document.querySelectorAll("article.user")].at(-1).innerText.includes("Keep the leftover balance")', 'The comments were not sent')
  await until('document.querySelector(".plan-banner").textContent.includes("answered")', 'The plan still takes comments', plan)
  await submit('claude-plan')
  await click('.request .options button:first-child')
  await check(ready + ' && document.querySelector(".mode-chip span").textContent === "Auto"', 'Auto mode did not follow the plan')

  await click('.more')
  await click('.manage-plugins')
  await check('document.querySelectorAll(".plugins .plugin").length === 5 && !document.querySelector(".plugins .glyph-loading")', 'The plugins are missing')
  await capture('plugins')
  await type('commit', '.plugins input[type=search]')
  await check('document.querySelectorAll(".plugins .plugin").length === 1', 'The search did not filter')
  await click('.plugins .install')
  await capture('plugins-install')
  await click('.plugins .scope')
  await check('!!document.querySelector(".plugin-restart button:enabled") && document.querySelector(".plugins .switch")?.checked', 'The plugin was not installed')
  await type('', '.plugins input[type=search]')
  await check('document.querySelectorAll(".plugins .plugin").length === 5', 'The search did not reset')
  await click('.plugins .switch')
  await check('document.querySelector(".plugins .switch").checked === false && !document.querySelector(".plugins [aria-busy=true]")', 'The plugin was not turned off')
  await click('.plugins .uninstall')
  await capture('plugins-restart')
  await click('.plugins .plugin-ask .primary')
  await check('document.querySelectorAll(".plugins .switch").length === 1 && document.querySelector(".plugins .note").textContent.startsWith("Uninstalled")', 'The plugin was not uninstalled')
  await click('.plugin-tabs button:nth-child(3)')
  await capture('plugins-marketplaces')
  const before = await read('document.querySelectorAll("article").length')
  await click('.plugin-restart button')
  await check('!document.querySelector(".plugins") && !!document.querySelector(".routes .bookmarks") && ' + ready + ' && document.querySelector(".mode-chip span").textContent === "Auto"', 'The session did not restart in its mode')
  assert.ok(before > 5)
  await send('Emulation.clearDeviceMetricsOverride')
}
