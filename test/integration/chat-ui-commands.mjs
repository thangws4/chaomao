import assert from 'node:assert/strict'
import { writeFile, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { checkToolRows, resizeChat } from './reader.mjs'
import { checkMenu } from './action-menu.cjs'

export async function run({ contexts, evaluate, until, send }) {
  let frame
  for (const ctx of contexts) if (await evaluate('!!document.querySelector("footer textarea")', ctx)) frame = ctx
  assert.ok(frame, 'Thiếu chat')
  const run = expr => evaluate(expr, frame)
  const check = (expr, reason) => until(expr, reason, frame)
  // VS Code shows the size once the picture has loaded. Another picture opens in the same tab and would stop the loading.
  const opened = (size, reason) => until(`document.querySelector('.statusbar')?.textContent.includes('${size}')`, reason)
  const click = selector => run(`document.querySelector('${selector}').click()`)
  const type = text => run(`(() => {
    const input = document.querySelector('textarea')
    input.focus()
    input.value = ${JSON.stringify(text)}
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
  const key = (key, flags = {}) => run(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown',
    ${JSON.stringify({ bubbles: true, key, ...flags })}))`)
  const submit = async text => { await type(text); await key('Enter') }
  const ready = '!!document.querySelector(".model:enabled") && !document.querySelector("textarea").readOnly'
  const theme = process.env.READER_THEME
  const emulateMotion = theme === 'contrast'
  const reduced = emulateMotion || theme === 'custom'
  const hold = name => writeFile(join(process.env.HOME, 'hold-' + name), '')
  const release = name => unlink(join(process.env.HOME, 'hold-' + name))
  if (theme) {
    await send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 990, deviceScaleFactor: 1, mobile: false })
    await wait(500)
    assert.ok(await run(`document.body.classList.contains('vscode-${theme === 'contrast' ? 'high-contrast' : theme === 'custom' ? 'light' : theme}')`))
    if (emulateMotion) await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }, frame.sessionId)
    assert.equal(await run('matchMedia("(prefers-reduced-motion: reduce)").matches'), emulateMotion)
    if (theme === 'custom') assert.ok(await run('document.body.classList.contains("vscode-reduce-motion")'), 'VS Code did not enable reduced motion')
  }
  await run(`window.onanimationstart = e => {
    if (e.animationName === "arrive") e.target.dataset.arrivals = String(Number(e.target.dataset.arrivals || 0) + 1)
  }`)
  for (const width of theme ? [320, 480] : [0]) {
    const clip = width && await resizeChat({ evaluate, send }, frame, width)
    const capture = async name => {
      if (!theme) return
      await wait(200)
      assert.ok(await run(`[document.documentElement, ...document.querySelectorAll("header,main,footer,.composer,.toolbar,.picker,.model-effort,.model-name,[role=listbox]")]
        .every(el => el.scrollWidth <= el.clientWidth)`), 'Tràn ngang ' + name)
      if (name === 'slash' || name === 'model' || name === 'mode') {
        assert.ok(await run(`(() => {
          const r = document.querySelector('.picker').getBoundingClientRect()
          return r.top >= 0 && r.bottom <= document.querySelector('.composer').getBoundingClientRect().top &&
            r.left >= 0 && r.right <= innerWidth && r.height > 60
        })()`), 'Cắt popup ' + name)
      }
      const result = await send('Page.captureScreenshot', { format: 'png', clip })
      await writeFile(join(process.env.READER_CAPTURE, [theme, width, name].join('-') + '.png'), Buffer.from(result.data, 'base64'))
    }
    await check(ready, 'Tab cũ chưa sẵn sàng')
    const original = await run('document.querySelectorAll("nav span").length')
    if (theme) await hold('startup')
    await submit('/new')
    if (theme) {
      await check('document.querySelectorAll("nav span").length === ' + (original + 1) +
        ' && !!document.querySelector(".intro .codicon-loading") && document.querySelector(".intro small").textContent === "Connecting…"',
      'Missing Connecting indicator')
      await capture('connecting')
      await run('window.hero = document.querySelector(".intro"); window.welcomeTop = document.querySelector(".composer").getBoundingClientRect().top')
      if (reduced) assert.equal(await run('hero.getAnimations({subtree:true}).length'), 0)
      await release('startup')
    }
    await check('document.querySelectorAll("nav span").length === ' + (original + 1) + ' && document.querySelector(".welcome h1")?.textContent === "Antigravity" && ' + ready, 'Không tạo phiên cùng tài khoản')
    await run('window.draft = document.querySelector("textarea"); draft.focus()')
    assert.ok(await run(`Math.abs(document.querySelector(".welcome .intro").getBoundingClientRect().top +
      document.querySelector(".composer").getBoundingClientRect().bottom - innerHeight) < 80`), 'Welcome lệch tâm')
    await capture('welcome')
    if (theme) {
      assert.ok(await run(`hero === document.querySelector(".intro") && !hero.querySelector(".codicon-loading") &&
        hero.querySelector("small").textContent === 'Ask a question or describe a task.' &&
        Math.abs(welcomeTop - document.querySelector(".composer").getBoundingClientRect().top) < 2 &&
        Number(hero.dataset.arrivals || 0) === ${reduced ? 0 : 1}`), 'Welcome shifted or replayed on connection')
      await checkMenu(run, send, 'header .more', theme === 'custom')
      assert.ok(await run(`document.querySelector('.menu button:disabled[title]')?.title.includes("cannot be opened") &&
        document.querySelectorAll('.menu button').length === 9`), 'Missing terminal explanation or chat actions')
      await capture('chat-menu')
      await key('Escape')
      assert.ok(await run('!document.querySelector(".menu") && document.activeElement.matches(".more")'))
    }
    if (!theme) {
      assert.ok(await run('!document.querySelector("main .account")'), 'A duplicate account switcher appeared in the welcome area')
      await click('header .account')
      await check('document.querySelector(".accounts[open] button.record:disabled")?.textContent.includes("System default")',
        'The header no longer opens the account picker')
      await click('.accounts .dismiss')
      await check('!document.querySelector(".accounts[open]")', 'The account picker did not close')
      await type('/')
      await check('document.querySelector("#suggestions button")?.textContent.includes("/help") && document.querySelectorAll(".source").length === 1', 'Thiếu lệnh cục bộ')
      assert.ok(await run(`(() => {
        const r = document.querySelector('.picker').getBoundingClientRect()
        return r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth
      })()`), 'Cắt popup khi phiên trống')
      await key('ArrowDown')
      await key('Tab')
      assert.equal(await run('draft.value'), '/model ')
      await key('Enter')
      await check('document.activeElement.matches(".picker input")', 'Không focus bộ chọn mô hình')
      await key('Escape')
      await check('document.activeElement === draft', 'Không trả focus')
      await type('giữ bản nháp')
      await run('draft.select()')
      await click('.slash')
      await key('Enter')
      await check('!!document.querySelector(".help[open]") && draft.value === "giữ bản nháp"', 'Mất nháp khi mở trợ giúp')
      await click('.help button')
      await submit('/mode')
      await check('document.querySelectorAll("#settings-list button").length === 2 && !document.querySelector(".picker").textContent.includes("Auto")', 'Sai danh sách chế độ')
      await key('Escape')
      await submit('/sessions')
      await check('!!document.querySelector("dialog[open] .record")', 'Không mở lịch sử')
      await click('dialog[open] .toolbar button')
      await submit('/agent')
      await check('document.querySelector(".accounts[open]")?.innerText.includes("Antigravity")', 'Thiếu tài khoản')
      await click('.accounts .dismiss')
      await check('!document.querySelector(".accounts[open]")', 'Chưa đóng chọn tài khoản')
      await submit('/missing args')
      await check('document.querySelector(".composer [role=alert]")?.textContent.includes("terminal") && draft.value === "/missing args"', 'Không giữ lệnh thiếu')
      assert.ok(await run('!document.querySelector("article")'), 'Lệnh nội bộ đã gửi prompt')
    }
    await submit('Fix the countdown and check edge cases.')
    await check('!!document.querySelector(".assistant .code") && ' + ready, 'Không có phản hồi')
    assert.ok(await run(`(() => {
      const pane = document.querySelector('main').getBoundingClientRect()
      const footer = document.querySelector('footer').getBoundingClientRect()
      return document.activeElement === draft && draft === document.querySelector('textarea') &&
        !document.querySelector('main.welcome, main .intro, main h1') &&
        document.querySelector('header').getBoundingClientRect().bottom <= pane.top &&
        pane.bottom <= footer.top && footer.bottom >= innerHeight - 1 &&
        document.querySelector('main article').getBoundingClientRect().top <= pane.top + 16 &&
        document.querySelector('.composer').getBoundingClientRect().bottom > innerHeight - 60 &&
        document.querySelector('.preview .thought-preview')?.textContent.includes('countdown rounds')
    })()`), 'Mất focus, hero còn chiếm chỗ, composer lệch đáy hoặc mất xem trước')
    await check('!!document.querySelector(".assistant .reply button:enabled")', 'Thiếu sao chép câu trả lời đã xong')
    await run('window.fontsReady = false; document.fonts.ready.then(() => { window.fontsReady = true })')
    await check(`fontsReady && ['14px Geist','13px "Ioskeley Mono Term"'].every(f => document.fonts.check(f)) &&
      [...document.fonts].filter(f => f.status === "loaded" && /Geist|Ioskeley/.test(f.family)).length >= 2`, 'Bundled fonts did not load')
    assert.ok(await run(`[['.assistant p', 'Geist', 14, 20], ['header .more', 'Geist', 13, 16],
      ['.thought-preview', 'Geist', 12, 18], ['.code code', 'Ioskeley Mono Term', 13, 20]].every(([sel, name, size, line]) => {
        const style = getComputedStyle(document.querySelector(sel))
        return style.fontFamily.includes(name) && style.fontSize === size + 'px' && style.lineHeight === line + 'px'
      })`), 'Unexpected chat typography')
    // Compare the response itself, without a hovered row or the composer focus ring.
    // Leave the pointer on the footer: the frame keeps the last position it received.
    const rest = () => theme && send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: clip.x + 4, y: clip.y + clip.height - 4 })
    await rest()
    await run('draft.blur()')
    await capture('reader')
    if (theme) assert.ok(await run(`(() => {
      const box = selector => document.querySelector(selector).getBoundingClientRect()
      const left = box('.assistant p').left
      const chevron = box('.work > .glyph')
      const hit = document.elementFromPoint(chevron.left + 7, chevron.top + 7)
      return ['.work', '.step .glyph', '.code'].every(selector => Math.abs(box(selector).left - left) < 1) &&
        box('.group').top >= box('.userActions').bottom && box('.group').top - box('.bubble').bottom < 30 && box('.assistant').top - box('.group').bottom === 20 &&
        document.querySelectorAll('.group .glyph-failed, .group .glyph-loading').length === 0 && !!hit.closest('.work')
    })()`), 'The response is not aligned with the reading column')
    const move = async selector => {
      const [x, y] = await run(`(() => {
        const r = document.querySelector('${selector}').getBoundingClientRect()
        return [r.right - 12, r.top + 12]
      })()`)
      const hovered = `document.querySelector('${selector}').matches(':hover')`
      // A real pointer keeps moving. A single synthetic event can miss a frame that has just been laid out.
      for (let i = 0; i < 10 && !await run(hovered); i++) {
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: clip.x + x - i % 2, y: clip.y + y })
        await wait(100)
      }
      assert.ok(await run(hovered), 'Missing hover ' + selector)
    }
    if (theme) {
      const shown = selector => check(`getComputedStyle(document.querySelector('${selector}')).opacity === '1'`, 'Hidden actions ' + selector)
      const tops = () => run('[...document.querySelectorAll("main article")].map(node => node.getBoundingClientRect().top)')
      const resting = await tops()
      assert.equal(await run('getComputedStyle(document.querySelector(".reply")).opacity'), theme === 'contrast' ? '1' : '0')
      await move('.assistant')
      await shown('.reply')
      await move('.bubble')
      await shown('.userActions')
      await capture('actions')
      await run('document.querySelector(".reply button").focus()')
      await shown('.reply')
      assert.deepEqual(await tops(), resting, 'Hovering or focusing an action moved the transcript')
      await rest()
    }
    await run('draft.focus()')
    if (!theme) {
      assert.ok(await run('!!document.querySelector(".preview .diff .line.add")'), 'A closed group hides its changes')
      await click('.preview .step:has(.counts)')
      await check('!!document.querySelector(".detail:not([hidden])") && document.querySelectorAll(".steps .step").length === 5', 'Không mở diff từ xem trước')
      await click('.summary')
      await check('!document.querySelector(".detail:not([hidden])") && !!document.querySelector(".diff") && !!document.querySelector(".steps.preview .thought-preview")',
        'Collapsing the work group did not hide the output and restore the thought preview')
    }
    await type('/')
    await check('document.querySelectorAll("#suggestions button").length === 8 && document.querySelectorAll(".source").length === 2', 'Trùng hoặc thiếu lệnh ACP')
    await capture('slash')
    await key('Escape')
    await submit('/model')
    await check('!!document.querySelector("#settings-list")', 'Thiếu bộ chọn')
    if (theme === 'custom') {
      assert.deepEqual(await run(`(() => {
        const menu = getComputedStyle(document.querySelector('.catalog'))
        const option = getComputedStyle(document.querySelector('.catalog .highlight'))
        return [menu.backgroundColor, menu.color, option.backgroundColor, option.color]
      })()`), ['rgb(231, 240, 247)', 'rgb(32, 57, 81)', 'rgb(199, 223, 238)', 'rgb(17, 44, 72)'],
      'Model did not adopt the customized VS Code Quick Input palette')
      assert.ok(await run(`['.model-effort', '.effort-reading'].every(sel => {
        const element = document.querySelector(sel)
        const style = getComputedStyle(element)
        return element.textContent === 'High' && style.backgroundColor === 'rgb(0, 71, 74)' && style.color === 'rgb(245, 255, 255)'
      }) && (() => {
        const sample = document.createElement('i')
        sample.style.backgroundColor = 'color-mix(in srgb, #008060 55%, transparent)'
        document.body.append(sample)
        const expected = getComputedStyle(sample).backgroundColor
        sample.remove()
        return getComputedStyle(document.querySelector('.effort-rail'), '::before').backgroundColor === expected
      })()`),
      'Incorrect themed effort badge or progress fill')
    }
    await capture('model')
    await key('Escape')
    assert.ok(await run('!document.querySelector(".effort-control") && document.querySelector(".model .model-effort")?.textContent === "High"'))
    if (theme) {
      await click('.mode-chip')
      await check('!!document.querySelector(".mode-picker [aria-selected=true]")', 'Thiếu chế độ đang dùng')
      await capture('mode')
      await key('Escape')
    }
    if (!theme) {
      await submit('/help')
      await check('!!document.querySelector(".help[open]")', 'Không ưu tiên lệnh nội bộ')
      await click('.help button')
      await submit('/help tools')
      await check('document.body.textContent.includes("ACP help OK") && ' + ready, 'Mất lệnh có đối số')
      await type('/status')
      await key('Enter', { isComposing: true })
      await key('Enter', { shiftKey: true })
      assert.equal(await run('draft.value'), '/status')
      await key('Enter')
      await check('document.body.textContent.includes("ACP status OK") && ' + ready, 'Sai phiên ACP')
      await submit('/tmp/project/file.ts')
      await check('document.querySelectorAll(".user").length === 4 && ' + ready, 'Bắt nhầm đường dẫn')
      await submit('ui-copy-response')
      await check('document.querySelector("main article:last-child.notice")?.textContent.includes("A background operation completed.") && ' +
        '[...document.querySelectorAll("article.assistant")].at(-1)?.querySelector(".reply button")?.textContent === "Copy response" && ' + ready,
      'Missing Copy response on the last answer before a notice')
      await run(`[...document.querySelectorAll("article.assistant")].at(-1).querySelector('.reply button[aria-label="Copy response"]').click()`)
      await until('document.querySelector(".part.statusbar")?.textContent.includes("Copied.")', 'Clipboard write was not acknowledged')
    }
    await submit('ui-response-media')
    await check('document.querySelectorAll(".chart").length === 7 && ' + ready, 'Missing Mermaid and raster response')
    const chartImage = '.chart .picture-open img'
    const decoded = selector => `Array.from(document.querySelectorAll(${JSON.stringify(selector)})).filter(img => img.naturalWidth > 0).length`
    await check(decoded(chartImage) + ' === 4', 'The chart, flowchart, sequence diagram or Gantt did not render')
    await check('[...document.querySelectorAll(".chart")].slice(4).every(c => c.querySelector(".diagram-status")?.textContent.includes("Could not render this diagram"))',
      'Dense ticks or invalid Mermaid did not fall back')
    assert.ok(await run(`[...document.querySelectorAll(".chart")].slice(4).every(c =>
      c.querySelector("details code")?.textContent && c.querySelector("details .copy:enabled"))`),
    'Missing source or copy for an unsupported diagram')
    await run('window.gantt = document.querySelectorAll(".chart")[3]')
    const svg = await run('decodeURIComponent(gantt.querySelector("img").src.split(",").slice(1).join(","))')
    assert.match(svg, /class="titleText"[^>]*>Lịch phát triển tính năng<\/text>/)
    assert.match(svg, /<rect [^>]*class="task task0/)
    assert.match(svg, /<rect [^>]*class="task milestone [^>]*rotate\(45deg\)/)
    const labels = Array.from(svg.matchAll(/<text [^>]*>([^<]+)<\/text>/g), match => match[1].trim())
    for (const task of ['Thiết kế', 'Triển khai', 'Kiểm thử', 'Phát hành']) assert.ok(labels.includes(task), 'Missing task ' + task)
    assert.ok(labels.includes('22/12') && labels.includes('29/12'), 'Gantt dates or format changed')
    if (theme) {
      await run('gantt.querySelector("summary").click(); gantt.scrollIntoView({block:"center"})')
      await capture('gantt')
      await run('gantt.querySelector(".picture-open").click()')
      await opened('580x', 'Cannot inspect the full-size Gantt')
      await run('gantt.querySelector(".copy").click(); gantt.querySelector("summary").click()')
    }
    await click('.chart:last-of-type summary')
    assert.equal(await run('document.querySelector(".chart details[open] code")?.textContent.trim()'), 'not-a-diagram')
    assert.ok(await run('!document.querySelector(".markdown img:not([src^=data])") && ' +
      'document.querySelector(".markdown .link")?.textContent === "Remote image"'), 'Remote image was not presented as a link')
    assert.equal(await run('document.querySelectorAll(".markdown .preview-image").length'), 2, 'Local image loaded before approval')
    await click('.markdown p .response-image:nth-child(1) .preview-image')
    await check(decoded('.markdown .response-image .picture-open img') + ' === 1', 'Encoded local path did not open')
    await click('.markdown .response-image .picture-open')
    await opened('128x64', 'Preview cannot be enlarged')
    await click('.markdown .preview-image')
    await check('document.querySelector(".markdown .image-status")?.textContent.includes("Outside workspace")',
      'Workspace-external image was not rejected')
    await run('document.querySelector("article.image").scrollIntoView({ block: "center" })')
    await check(decoded('article.image .picture-open img') + ' === 1', 'ACP image did not render')
    const imageGroup = 'article.group:has(+ article.image)'
    if (await run(`!!document.querySelector('${imageGroup} .summary[aria-expanded=false]')`))
      await click(imageGroup + ' .summary')
    await click(imageGroup + ' .tool .step')
    await run(`document.querySelector('${imageGroup} .tool .response-image').scrollIntoView({block:"center"})`)
    await check(decoded('.tool .picture-open img') + ' === 1', 'Tool image was lost on status update')
    if (theme) {
      await run('document.querySelector(".chart").scrollIntoView({block:"center"})')
      await capture('media')
    }
    await run('document.querySelector("main").scrollTop = document.querySelector("main").scrollHeight')
    await check('!document.querySelector(".jump")', 'Latest stayed visible at the bottom')
    await hold('table')
    await hold('finish')
    await submit('ui-reader-table')
    await check('document.querySelector("main article:last-child[data-streaming]")?.textContent.includes("focused checks")', 'Missing first chunk')
    await run('window.replyNode = document.querySelector("main article:last-child")')
    await capture('streaming')
    await release('table')
    await check('!!replyNode.querySelector(".table tbody") && replyNode.hasAttribute("data-streaming")', 'Missing second chunk')
    await release('finish')
    await check('!document.querySelector("[data-streaming]") && ' + ready, 'Streaming indicator persisted after completion')
    await capture('reader-table')
    if (theme) assert.ok(await run(`replyNode === document.querySelector("main article:last-child") &&
      document.activeElement === draft && Number(replyNode.dataset.arrivals || 0) === ${reduced ? 0 : 1}`),
    'Response animation restarted or focus changed between chunks')
    await hold('silent')
    await submit('ui-silent')
    // Sending goes to the end. The response arrives while the user reads above.
    await check('!!document.querySelector("footer .stop") && (m => m.scrollHeight - m.clientHeight - m.scrollTop < 24)(document.querySelector("main"))', 'Sending did not show the newest message')
    await run(`(() => {
      const main = document.querySelector('main')
      main.scrollTop = 0
      main.dispatchEvent(new Event('scroll'))
    })()`)
    await release('silent')
    await check('!!document.querySelector(".jump button") && ' + ready, 'Latest did not appear after a new message')
    const bounds = await run(`(() => {
      const box = selector => {
        const { top, bottom } = document.querySelector(selector).getBoundingClientRect()
        return { top, bottom }
      }
      return { header: box('header'), main: box('main'), footer: box('footer'), latest: box('.jump button'), height: innerHeight }
    })()`)
    const { header, main, footer, latest, height } = bounds
    assert.ok(await run('!!document.querySelector("main table") && !!document.querySelector("article.image img")'), 'Missing table or image at Latest')
    assert.ok(header.top >= 0 && header.bottom <= main.top && main.bottom > main.top && main.bottom <= footer.top &&
      Math.abs(footer.bottom - height) <= 1 && latest.top >= main.top && latest.bottom <= main.bottom,
    'Latest displaced the transcript or composer ' + JSON.stringify(bounds))
    await capture('latest')
    await click('.jump button')
    await check(`!document.querySelector(".jump") && document.querySelector("main article:last-child").textContent.includes("The delayed answer arrived.") &&
      document.querySelector("main article:last-child").getBoundingClientRect().bottom <= document.querySelector("main").getBoundingClientRect().bottom`,
      'Latest did not return to the newest message')
    if (theme) {
      await checkToolRows({ submit, hold, release, run, send, check, clip, capture })
      await hold('silent')
      await submit('ui-silent')
      await check('!!document.querySelector("main[data-running]") && document.querySelector(".activity")?.textContent.includes("Responding")', 'The running turn is not visible')
      assert.equal(await run('document.getAnimations().some(a => a.animationName === "working")'), !reduced, 'Wrong motion setting for the running indicator')
      await run('(() => { const now = performance.now.bind(performance); window.realNow = performance.now; performance.now = () => now() + 20000 })()')
      await check('document.querySelector(".activity")?.textContent.includes("Waiting for Antigravity · no response yet")', 'Silence was not reported')
      await type('Then update the changelog.')
      await check('!!document.querySelector(".enqueue")', 'Missing Send later')
      await capture('silent')
      assert.ok(await run(`(() => {
        const [queue, stop, model] = ['.enqueue', '.stop', '.model'].map(s => document.querySelector('footer ' + s).getBoundingClientRect())
        return queue.width === stop.width && queue.top === stop.top && queue.right < stop.left && Math.abs(model.top + model.height / 2 - queue.top - queue.height / 2) < 2
      })()`), 'Send later is not aligned with the other controls')
      await run('performance.now = window.realNow')
      await click('.enqueue')
      await check('document.querySelector(".queue span")?.textContent === "Then update the changelog." && !document.querySelector("textarea").value', 'The queued message is not visible')
      await type('And open a pull request.')
      await click('.enqueue')
      await check('document.querySelectorAll(".queue li").length === 2 && document.querySelector(".queue .dock-title small").textContent === "2"', 'A second message cannot wait')
      await capture('queue')
      await click('.queue li:last-child .queue-edit')
      await check('document.querySelectorAll(".queue li").length === 1 && document.querySelector("textarea").value === "And open a pull request."', 'The second queued message did not come back')
      await type('')
      await click('.queue-edit')
      await check('!document.querySelector(".queue") && document.querySelector("textarea").value === "Then update the changelog."', 'The queued message did not come back')
      await type('')
      await release('silent')
      await check('!document.querySelector("main[data-running]") && !document.querySelector(".activity") && ' + ready, 'The running indicator persisted')
      await submit('wait-steer')
      await check('!!document.querySelector("main[data-running]")', 'The turn did not start')
      await type('Then update the changelog.')
      await check('!!document.querySelector(".send-now")', 'Missing Send now')
      await click('.send-now')
      await check('document.querySelector("main").textContent.includes("Steered: Then update the changelog.") && !document.querySelector("textarea").value && ' + ready,
        'The message did not reach the running turn')
      await submit('ui-question')
      await check('document.querySelectorAll(".question-card fieldset").length === 2 && document.activeElement.matches(".question-card") && document.querySelector(".question-card .primary").disabled',
        'The question is missing, not focused, or can be sent empty')
      await click('.question-card fieldset:nth-of-type(1) label:nth-of-type(2) input')
      await click('.question-card fieldset:nth-of-type(2) label:nth-of-type(1) input')
      await click('.question-card fieldset:nth-of-type(2) label:nth-of-type(3) input')
      await run(`(() => {
        const input = document.querySelector('.question-card input[type=text]')
        input.value = 'Keep the public API'
        input.dispatchEvent(new Event('input', { bubbles: true }))
      })()`)
      await check('!!document.querySelector(".question-card .primary:enabled")', 'The answer cannot be sent')
      await capture('question')
      await click('.question-card .primary')
      await check('!document.querySelector(".question-card") && document.querySelector("main").textContent.includes(\'"question_0":"all"\') &&' +
        ' document.querySelector("main").textContent.includes("Everything · Keep the public API · Lint, Unit tests") && ' + ready, 'The answer is wrong')
      await submit('ui-permission-diff')
      await check('document.querySelectorAll(".permission .diff .line").length > 3 && document.querySelector(".permission .diff .plain")', 'The permission does not show its change')
      assert.ok(await run('new Set([...document.querySelectorAll("[id]")].map(e => e.id)).size === document.querySelectorAll("[id]").length'), 'The page has duplicate IDs')
      await capture('permission-diff')
      await click('[data-kind=allow_once]')
      await check('!document.querySelector(".permission.request") && ' + ready, 'The permission did not close')
      await submit('ui-table')
      await check(ready + ' && document.querySelectorAll("main article:last-child td").length === 10', 'The table is missing')
      // Each word of a table must stay on one line. A path may wrap only after a slash.
      assert.deepEqual(await run(`(() => {
        const table = [...document.querySelectorAll('.markdown table')].at(-1), broken = []
        const walker = document.createTreeWalker(table, NodeFilter.SHOW_TEXT), range = document.createRange()
        for (let node; node = walker.nextNode();) for (const { 0: word, index } of node.data.matchAll(/[^\\s/]+/g)) {
          range.setStart(node, index)
          range.setEnd(node, index + word.length)
          if (range.getClientRects().length !== 1) broken.push(word)
        }
        const main = document.querySelector('main')
        return main.scrollWidth <= main.clientWidth ? broken : ['the page scrolls sideways', ...broken]
      })()`), [], 'A narrow column broke a word')
      await capture('table')
      await run(`window.addEventListener('message', ({ data }) => { if (data.type === 'patch' || data.type === 'snapshot') window.lastPatch = data })`)
      await submit('ui-header')
      await check('!!window.lastPatch && ' + ready, 'No patch arrived')
      // Let the last patches of a turn arrive before replacing the header.
      const background = async tasks => { await wait(300); return run(`window.dispatchEvent(new MessageEvent('message', { data: { ...window.lastPatch, patches: [],
        tabs: window.lastPatch.tabs.map(tab => tab.id === window.lastPatch.active ? { ...tab, header: { ...tab.header, background: ${tasks} } } : tab) } }))`) }
      const review = `{ id: 'b77ihue1l', name: 'Run three read-only Codex reviews in parallel and print their reports', startedAt: Date.now() - 127000 }`
      const limits = async fields => { await wait(300); return run(`window.dispatchEvent(new MessageEvent('message', { data: { ...window.lastPatch, patches: [],
        tabs: window.lastPatch.tabs.map(tab => tab.id === window.lastPatch.active ? { ...tab, ...${fields} } : tab) } }))`) }
      const reset = 'resetsAt: new Date().setHours(23, 30, 0, 0)'
      await limits(`{ near: { minutes: 300, used: 92, ${reset} } }`)
      await check('document.querySelector(".limit")?.textContent.includes("5-hour limit: 92% used · resets 23:30")', 'The limit warning is missing')
      await capture('limit-near')
      await limits(`{ limitEnds: new Date().setHours(23, 30, 0, 0), accounts: [
        { id: '1', provider: 'claude', name: 'Personal', issue: 'quota', current: true, left: 0, freeAt: new Date().setHours(23, 30, 0, 0) },
        { id: '2', provider: 'claude', name: 'Unknown', current: false }, { id: '3', provider: 'claude', name: 'Work', current: false, left: 62 }] }`)
      await check('!!document.querySelector(".limit .continue") && !!document.querySelector(".limit .switch-account")', 'The limit has no way forward')
      await capture('limit-reached')
      await click('.limit .switch-account')
      await check('[...document.querySelectorAll(".accounts .record")].map(e => e.innerText.replace(/\\s+/g, " ").trim()).join("|") === "Work 62% left|Unknown|Personal Current · Limit reached · free at 23:30"', 'The accounts are not sorted by room')
      await capture('accounts-room')
      await click('.accounts .dismiss')
      await limits('{ continueAt: new Date().setHours(23, 31, 0, 0) }')
      await check('document.querySelector(".limit")?.textContent.includes("Continues at 23:31")', 'The planned continuation is not visible')
      // Codex sends nothing for two minutes, and then says that it connects again.
      const codex = more => limits(`{ status: 'running', header: { ...tab.header, provider: 'codex', background: [], ${more} } }`)
      await run('void (window.beforeStall = window.lastPatch)')
      await codex('')
      await run('(() => { const now = performance.now.bind(performance); window.realNow = performance.now; performance.now = () => now() + 121000 })()')
      await check('document.querySelector(".limit.stalled")?.textContent.includes("Codex has sent nothing for over 2 minutes") && !!document.querySelector(".stalled .nudge:enabled")', 'The silence of Codex is not reported')
      assert.ok(await run('document.documentElement.scrollWidth <= document.documentElement.clientWidth'), 'The report of the silence is too wide')
      await capture('stalled')
      await codex('reconnecting: true')
      await check('!document.querySelector(".stalled") && document.querySelector(".activity")?.textContent.includes("Codex disconnected · reconnecting")', 'The new connection is not reported')
      assert.ok(await run('[...document.querySelectorAll(".activity span")].every(e => e.scrollWidth <= e.clientWidth || !e.clientWidth)'), 'The report of the new connection is cut off')
      await capture('reconnecting')
      await run('performance.now = window.realNow')
      await run('window.dispatchEvent(new MessageEvent("message", { data: { ...window.beforeStall, patches: [] } }))')
      await background('[' + review + ']')
      await check('/^2m 0[78]s$/.test(document.querySelector(".background li small")?.textContent) && !!document.querySelector("nav .active .dot.running")', 'The background command is not visible')
      assert.ok(await run('document.querySelector(".background li").offsetHeight <= 28'), 'The background command does not fit on one line')
      assert.ok(await run('!!document.querySelector(".background .stop-task:enabled")'), 'The background command cannot be stopped')
      await capture('background')
      // Replace the host's answers, because the fake agent has no real tasks.
      await run(`(() => {
        const at = seconds => Date.now() - seconds * 1000
        const codex = (id, name, model, effort, account, activity, more) => ({ id, parent: 'b77ihue1l', kind: 'agent', provider: 'codex', name, model, effort,
          account, activity, state: 'running', startedAt: at(120), tokens: 184000, ...more })
        const nodes = [
          { id: 'b77ihue1l', kind: 'command', provider: 'codex', name: 'Run three read-only Codex reviews in parallel and print their reports', state: 'running', startedAt: at(127) },
          codex('run-1', 'Review src/ for data loss and permission changes', 'gpt-6.2-sol', 'high', 'System default', 'rg -n "queued" src/chat'),
          codex('run-2', 'Review webview/ and packaging', 'gpt-6.3-astra', 'xhigh', 'Work', 'sed -n 1,120p webview/chat/state.ts'),
          codex('run-3', 'Explain two integration failures', 'gpt-6.2-sol', 'medium', 'Work', '', { state: 'failed', endedAt: at(40) }),
          { id: 'agent1', kind: 'agent', provider: 'claude', name: 'Architecture review', type: 'general-purpose', model: 'claude-opus-5-6', effort: 'high',
            account: 'System default', activity: 'Read src/chat/view.ts', state: 'running', startedAt: at(64), tokens: 41200 },
          { id: 'agent2', kind: 'agent', provider: 'claude', name: 'Find callers', type: 'Explore', model: 'claude-haiku-4-5-20251001', effort: 'low',
            account: 'System default', state: 'completed', startedAt: at(90), endedAt: at(70), tokens: 9100 },
          { id: 'build', kind: 'command', name: 'Build the extension', state: 'completed', startedAt: at(80), endedAt: at(74) }]
        window.agentReplies = e => {
          const { type, tab } = e.data ?? {}
          if (e.data?.fake) return
          if (type === 'map') { e.stopImmediatePropagation(); say({ type, tab, nodes }) }
          if (type === 'task') e.stopImmediatePropagation()
        }
        const say = data => dispatchEvent(new MessageEvent('message', { data: { ...data, fake: true } }))
        window.addEventListener('message', agentReplies, true)
        window.say = say
      })()`)
      await click('.workers')
      await check('document.querySelectorAll(".map-graph .node-card").length === 8 && document.querySelectorAll(".map-graph > svg path").length === 7', 'The overview does not show every agent')
      const cardText = id => `document.querySelector('.node-card[data-id="${id}"]').innerText`
      assert.ok(await run(`['GPT-6.3 Astra', 'Xhigh', 'Work'].every(text => ${cardText('run-2')}.includes(text))`), 'The card does not name the model, effort and account')
      assert.ok(await run(`['Haiku 4.5', 'Low'].every(text => ${cardText('agent2')}.includes(text)) && ${cardText('build')}.includes('Shell command')`), 'Wrong agent identity')
      // Every line must end at its card and stay off the other cards.
      assert.deepEqual(await run(`(() => {
        const cards = [...document.querySelectorAll('.map-graph .node-card')].map(el => [el.dataset.id, el.getBoundingClientRect()])
        const base = document.querySelector('.map-graph').getBoundingClientRect()
        return [...document.querySelectorAll('.map-graph > svg path')].flatMap(path => {
          const hits = new Set()
          for (let i = 4; i < path.getTotalLength() - 4; i += 4) {
            const p = path.getPointAtLength(i), x = p.x + base.left, y = p.y + base.top
            for (const [id, r] of cards) if (x > r.left + 2 && x < r.right - 2 && y > r.top + 2 && y < r.bottom - 2) hits.add(id)
          }
          return [...hits]
        })
      })()`), [], 'A line crosses a card')
      assert.ok(await run('(() => { const d = document.querySelector(".tasks"); return d.scrollWidth <= d.clientWidth })()'), 'The map scrolls sideways')
      await wait(200)
      await capture('agent-map')
      await click('.node-card[data-id="run-1"]')
      await run(`say({ type: 'task', tab: window.lastPatch.active, id: 'run-1', detail: {
        command: 'codex exec --sandbox read-only "Review src/ for data loss and permission changes"', prompt: 'Review src/ for data loss and permission changes.',
        steps: [{ kind: 'command', text: 'git diff --stat HEAD' }, { kind: 'command', text: 'pnpm exec vitest run test/unit/chat.test.ts', failed: true },
          { kind: 'message', text: 'The unit tests cannot start in the sandbox. I will read the callers instead.' }, { kind: 'command', text: 'rg -n "queued" src/chat' }] } })`)
      await check('document.querySelectorAll(".agent-window ol li").length === 5', 'The progress is missing')
      assert.ok(await run(`['GPT-6.2 Sol', 'High', 'Codex · System default', '184K tokens'].every(text => document.querySelector('.agent-window dl').innerText.includes(text))`), 'The window does not name the agent')
      assert.ok(await run('[...document.querySelectorAll(".agent-window dd")].every(el => el.scrollWidth <= el.clientWidth && el.offsetHeight < 22)'), 'The agent details are cut off or wrap')
      assert.ok(await run('document.querySelector(".agent-window form .primary").disabled'), 'An empty change can be sent')
      await run(`(() => {
        const input = document.querySelector('.agent-window input')
        input.value = 'Only review src/chat'
        input.dispatchEvent(new Event('input', { bubbles: true }))
      })()`)
      await check('!!document.querySelector(".agent-window form .primary:enabled")', 'The change cannot be sent')
      await capture('agent-window')
      // The real host does not know this agent, so it must refuse and keep the text.
      await click('.agent-window form .primary')
      await check('document.querySelector(".agent-window form small").textContent.startsWith("Could not send") && document.querySelector(".agent-window input").value === "Only review src/chat"' +
        ' && !!document.querySelector(".agent-window .stop-task:enabled")', 'A refused request lost the text or locked the controls')
      await click('.agent-window .dismiss')
      await check('!document.querySelector(".agent-window") && !!document.querySelector(".tasks[open]")', 'Closing the window closed the map')
      await run('window.removeEventListener("message", agentReplies, true)')
      await click('.tasks .dismiss')
      await background('[]')
      await check('!document.querySelector(".background") && !document.querySelector("nav .active .dot.running")', 'The finished background command is still visible')
      await submit('/sessions')
      await check('document.querySelectorAll(".sessions[open] .record").length === 7', 'Missing past sessions')
      assert.ok(await run('document.activeElement.matches(".sessions input")'), 'The session search is not focused')
      assert.deepEqual(await run('[...document.querySelectorAll(".sessions section")].map(s => s.ariaLabel)'),
        ['Today', 'Yesterday', 'Previous 7 days', 'Older', 'Sessions'])
      assert.ok(await run('[...document.querySelectorAll(".sessions .record")].every(r => r.offsetHeight <= 32 && r.scrollWidth <= r.clientWidth)'), 'A session does not fit on one line')
      await capture('sessions')
      await key('ArrowDown')
      assert.ok(await run('document.activeElement === document.querySelector(".sessions .record")'), 'ArrowDown did not reach the first session')
      await run(`(() => {
        const input = document.querySelector('.sessions input')
        input.value = 'gantt'
        input.dispatchEvent(new Event('input', { bubbles: true }))
      })()`)
      await check('document.querySelectorAll(".sessions .record").length === 1', 'Session search did not filter')
      await click('.sessions .toolbar button')
    } else {
      await submit('ui-reader-steps')
      await check('document.querySelector("main article:last-child .extra")?.textContent === "+3" && ' + ready, 'Missing hidden step count')
      assert.deepEqual(await run('[...document.querySelectorAll("main article:last-child .preview .target")].map(t => t.textContent)'),
        ['4.ts', '5.ts', '6.ts', '7.ts', '8.ts'])
      await click('main article:last-child .extra')
      assert.ok(await run('document.activeElement.matches("main article:last-child .summary[aria-expanded=true]")'), 'Expanding older steps lost focus')
      assert.equal(await run('document.querySelectorAll("main article:last-child .steps .step").length'), 8)
    }
    await click('nav .active button:last-child')
    await check('document.querySelectorAll("nav span").length === ' + original, 'Không đóng được phiên tạm')
  }
  if (emulateMotion) await send('Emulation.setEmulatedMedia', { features: [] }, frame.sessionId)
  if (theme) await send('Emulation.clearDeviceMetricsOverride')
}
