import { FitAddon } from '@xterm/addon-fit'
import { active, api } from '../../webview/terminal'

// Fix geometry across VS Code versions, keeping the product's resize handshake.
FitAddon.prototype.proposeDimensions = () => ({ cols: 98, rows: 49 })
window.addEventListener('message', ({ data: m }) => {
  if (m.type !== 'inspect' || !active) return
  const { term } = active
  const button = document.querySelectorAll<HTMLButtonElement>('[role=tab]')[m.index]
  if (button.ariaSelected !== 'true') return button.click()
  term.write('', () => {
    if (term !== active?.term) return
    const buffer = term.buffer.active
    const text = Array.from({ length: term.rows }, (_, i) =>
      buffer.getLine(buffer.baseY + i)?.translateToString(true)).join('\n')
    let paste = ''
    if (buffer.type === 'alternate') {
      const listener = term.onData(value => { paste += value })
      term.paste('a\nb')
      listener.dispose()
    }
    const result = { index: m.index, lines: buffer.baseY, marker: text.includes('END-' + m.index),
      ready: text.includes('BEGIN-' + m.index), alt: buffer.type, modes: term.modes, paste,
      shape: term.options.cursorStyle, blink: term.options.cursorBlink, x: buffer.cursorX, y: buffer.cursorY }
    const report: (message: typeof result) => void = api.postMessage as (message: unknown) => void
    report(result)
  })
})

// Measure from xterm input to the production write callback containing its echo.
let timer = 0
window.addEventListener('message', ({ data: m }) => {
  if (m.type === 'stopProbe') clearInterval(timer)
  if (m.type !== 'probe' || !active) return
  const { term } = active
  const samples: number[] = []
  let start = 0, stopped = false, skipped = 0, supersededEcho = 0
  const report = api.postMessage as (m: unknown) => void
  term.onData(() => { start = performance.now() })
  const write = active.output.write.bind(active.output)
  active.output.write = (data, done, skip) => {
    const echo = data.includes('Z')
    if (skip) {
      skipped += skip
      if (data.slice(0, skip).includes('Z')) supersededEcho++
    }
    write(data, () => {
      done?.()
      if (echo && start) {
        samples.push(performance.now() - start)
        start = 0
        if (stopped) report({ samples, skipped, supersededEcho })
      }
    }, skip)
  }
  timer = window.setInterval(() => { if (!start) term.input('Z', true) }, 25)
  function stop(e: MessageEvent) {
    if (e.data.type !== 'stopProbe') return
    window.removeEventListener('message', stop)
    stopped = true
    if (!start) report({ samples, skipped, supersededEcho })
  }
  window.addEventListener('message', stop)
})
