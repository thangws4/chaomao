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
  await check(ready + ' && document.querySelector(".routes .account").ariaLabel.includes("Work")', 'The Claude tab is not ready')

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
  assert.ok(await read('!document.querySelector(".terminal")'), 'A command shows its output before it is opened')
  await click('.steps .step:has(.about)')
  await check('!!document.querySelector(".terminal .more-lines")', 'The command does not show its output')
  assert.ok(await read('document.querySelector(".steps .target.about").textContent === "Run the test suite" && document.querySelector(".more-lines").textContent === "3 more lines"'))
  await capture('claude-terminal')
  await click('.terminal .open-output')
  await until('[...document.querySelectorAll(".tabs-container .tab")].some(tab => tab.textContent.includes("Command output"))', 'The output did not open in the editor')

  await submit('ui-permission-diff')
  await click('.request [data-kind=allow_once]')
  await check(ready + ' && document.querySelector(".session-changes .counts")?.textContent.replace(/\\s/g, "") === "+2−1"', 'The header does not count the changes')
  assert.ok(await read('document.querySelector("nav .active b").textContent === "claude-command"'), 'The tab is not named after its first message')

  // A shell command shows the files that it changed, and only names of real files are links.
  await submit('claude-shell')
  await check(ready + ' && [...document.querySelectorAll("article:last-child .link")].some(l => l.textContent === "page.html")', 'The file name is not a link')
  assert.deepEqual(await read('[...document.querySelectorAll("main article:last-child code")].map(c => [c.textContent, !!c.querySelector(".link")])'),
    [['page.html', true], ['xdg-open page.html', false], ['missing.html', false], ['src/index.ts:1', true]])
  await check('document.querySelectorAll(".observed").length === 2 && [...document.querySelectorAll(".diff .line.add .plain")].some(l => l.textContent === "<p>New</p>")', 'The command does not show its changes')
  await capture('claude-shell')
  await read('[...document.querySelectorAll("main article:last-child .link")][0].click()')
  await until('!!document.querySelector(".tab.active[aria-label*=\'page.html\']")', 'The file did not open')
  await shot('file-link')

  // The predicted message is only a hint until Tab accepts it.
  await submit('claude-suggest')
  const hint = 'Commit the change and open a pull request'
  await check('document.querySelector("footer textarea").placeholder === ' + JSON.stringify(hint) + ' && !!document.querySelector(".suggestion")', 'The suggestion is missing')
  assert.ok(await read('document.querySelector("footer textarea").value === "" && document.querySelector("footer .send").disabled'), 'The suggestion is sent without consent')
  await capture('claude-suggestion')
  await read('document.querySelector("footer textarea").focus()')
  for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 })
  await check('document.querySelector("footer textarea").value === ' + JSON.stringify(hint) + ' && document.activeElement.matches("footer textarea") && !document.querySelector(".suggestion")', 'Tab did not accept the suggestion')
  await type('')
  await click('.suggestion')
  await check('document.querySelector("footer textarea").value === ' + JSON.stringify(hint), 'The button did not accept the suggestion')

  assert.deepEqual(await read(`[...document.querySelectorAll('.userActions')].flatMap(row => {
    const next = row.closest('article').nextElementSibling
    return next && next.getBoundingClientRect().top < row.getBoundingClientRect().bottom ? [next.className] : []
  })`), [], 'The buttons below a message cover the answer')
  // The hidden buttons below a message are wider than a short text, but do not stretch its bubble.
  await submit('wait')
  await wait(500)
  await click('footer .stop')
  await check(ready + ' && [...document.querySelectorAll(".user .bubble .plain")].at(-1).textContent === "wait"', 'The short message was not sent')
  assert.ok(await read('(() => { const user = [...document.querySelectorAll("article.user")].at(-1); return !!user.querySelector(".userActions small") && user.querySelector(".userActions").offsetWidth > user.querySelector(".plain").firstChild.length * 9 + 32 })()'), 'The buttons are too narrow for this check')
  assert.deepEqual(await read(`[...document.querySelectorAll('.user .bubble:not(:has(.open-file))')].flatMap(b => {
    const range = document.createRange(); range.selectNodeContents(b.querySelector('.plain'))
    const text = range.getBoundingClientRect(), box = b.getBoundingClientRect()
    return text.height < 30 && box.width - text.width > 34 ? [b.textContent + ' ' + (box.width - text.width)] : []
  })`), [], 'A bubble is wider than its text')
  await shot('short-message', await resizeChat({ evaluate, send }, frame, 480))

  // The conversation and the code can go back to before a message.
  const last = '[...document.querySelectorAll("article.user")].at(-1)'
  const goBack = async (message = last) => {
    await read(message + '.querySelector(".go-back").click()')
    await check('!!document.querySelector(".back-menu:popover-open")', 'The menu of the message did not open')
    // The browser follows a scrolled anchor from the next frame on.
    await wait(100)
  }
  await goBack()
  assert.deepEqual(await read('[...document.querySelectorAll(".back-menu:popover-open button")].map(b => b.textContent)'),
    ['Fork session from here', 'Rewind code to here', 'Fork session and rewind code'])
  // The menu touches the row of buttons, below or above it, and stays inside the chat.
  const gap = await read(`(() => { const menu = document.querySelector('.back-menu:popover-open').getBoundingClientRect(), row = ${last}.querySelector('.go-back').getBoundingClientRect()
    return { left: menu.left, right: innerWidth - menu.right, end: row.right - menu.right, below: menu.top - row.bottom, above: row.top - menu.bottom } })()`)
  await shot('go-back-first')
  assert.ok(gap.left >= 0 && gap.right >= 0 && (Math.abs(gap.below) < 8 || Math.abs(gap.above) < 8), 'The menu is not at its button: ' + JSON.stringify(gap))
  await capture('go-back')
  await read('document.querySelector(".back-menu:popover-open").hidePopover()')
  await goBack('[...document.querySelectorAll("article.user")].find(user => user.textContent.includes("claude-shell"))')
  await read('document.querySelector(".back-menu:popover-open button:nth-child(3)").click()')
  await until('document.querySelector(".monaco-dialog-box")?.innerText.includes("page.html")', 'The files to rewind are not listed')
  await shot('go-back-confirm')
  const tabs = await read('document.querySelectorAll("nav > span").length')
  await evaluate('[...document.querySelectorAll(".monaco-dialog-box .monaco-button")].find(b => b.textContent === "Rewind code").click()')
  await check('document.querySelectorAll("nav > span").length === ' + (tabs + 1) + ' && document.querySelector("footer textarea").value === "claude-shell" && ' + ready, 'The fork did not open with the message')
  await shot('forked', await resizeChat({ evaluate, send }, frame, 480))
  await click('nav .active button:nth-child(2)')
  await check('document.querySelectorAll("nav > span").length === ' + tabs + ' && ' + ready, 'The fork did not close')
  await read('[...document.querySelectorAll("nav > span")].find(tab => tab.textContent.includes("claude-command")).querySelector("button").click()')
  await check('document.querySelector("main").innerText.includes("Rewound the code. Restored files:")', 'The conversation does not show the restored files')
  assert.deepEqual(await read('[...document.querySelectorAll("main .diff")].filter(d => [...d.querySelectorAll("small")].some(s => s.textContent === "Rewound")).map(d => d.querySelector(".link").textContent)'), ['page.html', 'page.html'], 'The changes that were taken back are not marked')
  await read('document.querySelector("main .diff").scrollIntoView()')
  await capture('rewound')

  // Menus and choosers close with a click anywhere else.
  const clip = await resizeChat({ evaluate, send }, frame, 480)
  const press = async (x, y) => {
    for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: clip.x + x, y: clip.y + y, button: 'left', clickCount: 1 })
  }
  for (const [open, shown] of [['.more', '.menu'], ['header .account', '.accounts[open]'], ['.show-workers', '.tasks[open]'], ['.mode-chip', '.mode-picker'], ['.model', '.catalog']]) {
    if (open === '.show-workers') await click('.more')
    await click(open)
    await check('!!document.querySelector("' + shown + '")', 'Missing ' + shown)
    if (open === '.more') await shot('480-chat-menu', clip)
    await press(6, 130)
    await check('!document.querySelector("' + shown + '")', 'A click elsewhere left ' + shown + ' open')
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
