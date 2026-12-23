import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'

export async function checkToolRows({ submit, hold, release, run, send, check, clip, capture }) {
  // Advance only the webview clock between real ACP patches so that the
  // short and long durations are deterministic on slow and fast machines.
  await hold('suite')
  await hold('typecheck')
  await run('performance.now = () => 1000')
  try {
    await submit('ui-reader-columns')
    await check('!!document.querySelector("main article:last-child .in_progress")', 'Missing suite')
    await run('performance.now = () => 79000')
    await release('suite')
    await check('document.querySelectorAll("main article:last-child .in_progress").length === 2', 'Missing typecheck')
    await capture('working')
    await run('performance.now = () => 80000')
    await release('typecheck')
    await check('document.querySelector("main article:last-child.assistant .reply") && [...document.querySelectorAll(".group")].at(-1).querySelector(".work .failed")?.textContent === "2 failed"',
      'Missing failure count')
  } finally {
    await run('delete performance.now')
  }
  await run('window.toolGroup = [...document.querySelectorAll(".group")].at(-1); toolGroup.querySelector(".summary").click()')
  await check('toolGroup.querySelector(".summary").ariaExpanded === "true"', 'Work group did not open')
  await run('window.toolRows = [...toolGroup.querySelectorAll(".tool .step")]; document.activeElement.blur()')
  await capture('failed')
  const durations = await run('toolRows.map(row => row.querySelector("small")?.textContent ?? "")')
  assert.deepEqual(durations, ['', '1m 19s', '1s', '', ''], 'Unexpected tool times ' + JSON.stringify(durations))
  assert.ok(await run(`toolRows.every(row => {
    const verb = row.querySelector('.verb')
    const time = row.querySelector('small')
    const failed = verb.matches('.failed')
    return verb.title === row.querySelector('.sr').textContent && verb.title === (failed ? 'Failed' : 'Completed') &&
      !!verb.querySelector('.glyph-failed') === failed && !!verb.querySelector('.glyph').getBBox().width &&
      (!time || time.scrollWidth === time.clientWidth && getComputedStyle(time).fontVariantNumeric === 'tabular-nums') &&
      row.scrollWidth === row.clientWidth
  }) && (() => {
    const target = toolRows[1].querySelector('.target')
    return target.clientWidth > 0 && target.scrollWidth > target.clientWidth && getComputedStyle(target).textOverflow === 'ellipsis'
  })()`), 'Missing tool labels, time or ellipsis')
  const positions = () => run(`toolRows.map(row => ['.verb .glyph', '.target', 'small', ':scope > .glyph'].map(selector => {
    const box = row.querySelector(selector)?.getBoundingClientRect()
    return box && [box.left, box.right, box.top]
  }))`)
  const before = await positions()
  for (const [glyph, , time, chevron] of before) {
    assert.equal(glyph[0], before[0][0][0], 'Tool glyphs are not aligned')
    assert.equal(chevron[1], before[0][3][1], 'Tool chevrons are not aligned')
    if (time) assert.equal(time[1], before[1][2][1], 'Tool times are not aligned')
  }
  const contrast = await run('document.body.classList.contains("vscode-high-contrast")')
  const opacity = (row, selector) => run(`getComputedStyle(toolRows[${row}].querySelector('${selector}')).opacity`)
  assert.equal(await opacity(1, 'small'), '1', 'A failed step hid its duration')
  assert.equal(await opacity(2, 'small'), contrast ? '1' : '0', 'Wrong resting state for a completed step')
  // The row can still move after one read, and a single event would then miss it.
  for (let i = 0; i < 10 && !await run('toolRows[2].matches(":hover")'); i++) {
    const [x, y] = await run('(() => { const r = toolRows[2].getBoundingClientRect(); return [r.left + 30 + ' + i + ', r.top + 10] })()')
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: clip.x + x, y: clip.y + y })
    await wait(100)
  }
  await check('toolRows[2].matches(":hover") && getComputedStyle(toolRows[2].lastElementChild).opacity === "1" && getComputedStyle(toolRows[2].querySelector("small")).opacity === "1"', 'Missing hover time or chevron')
  await run('toolRows[0].focus()')
  const press = async (key, windowsVirtualKeyCode, code = key) => {
    for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode })
  }
  await press('Tab', 9)
  await check('toolRows[1].matches(":focus-visible") && getComputedStyle(toolRows[1].lastElementChild).opacity === "1"', 'Missing keyboard chevron')
  assert.deepEqual(await positions(), before, 'Hover or focus shifted tool columns')
  await capture('tools')
  await press(' ', 32, 'Space')
  await check('toolRows[1].ariaExpanded === "true" && toolRows[1].nextElementSibling.innerText.includes("Failed")', 'Missing failure details')
  await press(' ', 32, 'Space')
  await check('document.activeElement === toolRows[1] && toolRows[1].ariaExpanded === "false"', 'Tool row lost focus')
}

export async function resizeChat({ evaluate, send }, frame, width) {
  const bounds = () => evaluate(`(() => {
    const rect = document.querySelector('.part.auxiliarybar .view-agentAccounts-chatView')
      ?.closest('.pane')?.querySelector('.pane-body')?.getBoundingClientRect()
    if (!rect) return
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, scale: 1 }
  })()`)
  const before = await bounds()
  const x = await evaluate(`(() => {
    const edges = Array.from(document.querySelectorAll('.monaco-sash.vertical'), e => e.getBoundingClientRect())
    const edge = edges.find(r => r.height > 200 && Math.abs(r.x + r.width / 2 - ${before.x}) < 6)
    return edge && edge.x + edge.width / 2
  })()`)
  assert.ok(x, 'Thiếu thanh chia dọc')
  const drag = (type, x, buttons) => send('Input.dispatchMouseEvent', { type, x, y: before.y + 100, button: 'left', buttons, clickCount: 1 })
  await drag('mouseMoved', x, 0)
  await drag('mousePressed', x, 1)
  await drag('mouseMoved', x + before.width - width, 1)
  await wait(80)
  await drag('mouseReleased', x + before.width - width, 0)
  await wait(300)
  const clip = await bounds()
  assert.equal(clip.width, width, 'Sai chiều rộng ' + clip.width)
  assert.equal(await evaluate('innerWidth', frame), width)
  return clip
}

// Replay the fake agent's projected items in a temporary tab. This keeps the
// real pending request intact while capturing different stages of the turn.
export function previewTab() {
  const original = window.lastPatch
  const current = original.tabs.find(t => t.id === original.active)
  const tab = { ...current, route: undefined, segments: undefined, id: crypto.randomUUID(), status: 'idle', label: 'Antigravity · Demo',
    header: { ...current.header, account: 'Demo' } }
  const patch = (status, changes) => window.dispatchEvent(new MessageEvent('message', { data: {
    type: 'patch', active: tab.id, tabs: [...original.tabs, { ...tab, status }],
    patches: [{ tab: tab.id, items: changes }]
  } }))
  patch('idle', [])
  const items = window.readerItems.filter(Boolean)
  const tail = items.slice(items.findLastIndex(item => item.kind === 'user'))
  const [user, thought, plan, read, assistant, edit] = tail
  if (!edit?.diffs?.[0].preview) return false
  const ordered = [user, plan, thought, read,
    { ...read, toolKind: 'search', title: 'minutes', locations: [], output: '' }, edit,
    { ...read, toolKind: 'execute', title: 'pnpm test', locations: [], output: '3/3' },
    { kind: 'subagent', name: 'Review', task: 'Kiểm tra các mốc 0, 30 và 60 giây.', state: 'running' },
    assistant].map((item, id) => ({ ...item, id: String(id) }))
  window.stage = {
    start() { patch('running', [ordered[0], ordered[1], { ...ordered[2], streaming: true }]) },
    work() { patch('running', [...ordered.slice(2, 6), { ...ordered[6], status: 'in_progress' }, ordered[7]]) },
    finish() { patch('idle', [
      { ...ordered[1], entries: plan.entries.map(e => ({ ...e, status: 'completed' })) },
      ordered[6], { ...ordered[7], state: 'completed' }, { ...ordered[8], streaming: false }
    ]) },
    error() { patch('idle', [{ id: '9', kind: 'user', attachments: [], text: 'Kiểm tra toàn bộ dự án.' },
      { id: '10', kind: 'notice', text: 'Lost connection.' },
      { id: '11', kind: 'error', message: 'The CLI did not complete the turn. Try again.' },
      { id: '12', kind: 'user', attachments: [], text: '', tasks: [{ title: 'Review', agent: 'Codex · b', done: true }, { title: 'Tests', agent: 'Codex · b', done: false }] }]) },
    crowd() {
      const names = ['so sánh bản hiện tại với claude code extension đi', 'so sánh bản hiện tại với bản cũ', 'h so sánh bản hiện tại và nói rõ câu trả lời có khác không']
      const more = names.map((title, i) => ({ ...tab, id: 'crowd-' + i, title, status: ['running', 'idle', 'permission'][i], header: { ...tab.header, provider: ['claude', 'codex', 'claude'][i] } }))
      window.dispatchEvent(new MessageEvent('message', { data: { type: 'patch', active: 'crowd-2', tabs: [...original.tabs, tab, ...more], patches: [{ tab: 'crowd-2', items: ordered }] } }))
    },
    restore() { window.dispatchEvent(new MessageEvent('message', { data: { ...original, patches: [] } })) }
  }
  return true
}
