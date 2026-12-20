import { FitAddon } from '@xterm/addon-fit'
import { screen, theme, writer } from './screen'
import type { ClientMessage, HostMessage } from '../src/terminalPanel/protocol'

declare function acquireVsCodeApi(): {
  postMessage(message: ClientMessage): void
  setState(state: { reference?: string }): void
}
const api = acquireVsCodeApi()
const root = document.getElementById('terminal')!
const ended = document.getElementById('ended')!
const decoder = new TextDecoder('utf8', { ignoreBOM: true })
let active: ReturnType<typeof start> | undefined

function start(m: Extract<HostMessage, { type: 'start' }>) {
  root.replaceChildren()
  ended.hidden = true
  const tab = m.tab
  api.setState({ reference: m.reference })
  const term = screen(root, m)
  const fit = new FitAddon()
  term.loadAddon(fit)
  const output = writer(term, units => api.postMessage({ type: 'ack', tab, units }))
  const resize = () => {
    if (!root.clientWidth || !root.clientHeight) return
    const size = fit.proposeDimensions()
    if (!size) return
    const cols = Math.min(512, size.cols), rows = Math.min(256, size.rows)
    term.resize(cols, rows)
    api.postMessage({ type: 'resize', tab, cols, rows })
  }
  const observer = new ResizeObserver(resize)
  term.onData(data => {
    while (data.length) {
      let n = Math.min(65536, data.length)
      if (n < data.length && /[\ud800-\udbff]/.test(data[n-1])) n--
      api.postMessage({ type: 'input', tab, data: data.slice(0, n) })
      data = data.slice(n)
    }
  })
  term.attachCustomKeyEventHandler(e => !((e.ctrlKey || e.metaKey) && ['p', 'b', '`'].includes(e.key.toLowerCase())))
  const focus = () => { if (ended.hidden) term.focus() }
  let disposed = false
  term.write(m.snapshot, () => {
    if (disposed) return
    observer.observe(root)
    resize()
    focus()
  })
  return {
    term, tab, output, focus,
    dispose() {
      disposed = true
      observer.disconnect()
      output.dispose()
      term.dispose()
    }
  }
}

window.addEventListener('focus', () => {
  active?.focus()
  // Chromium can finish restoring the iframe's active element after focus.
  requestAnimationFrame(() => {
    if (document.hasFocus() && document.activeElement === document.body) active?.focus()
  })
})
new MutationObserver(() => {
  if (active) active.term.options.theme = theme()
}).observe(document.body, { attributes: true, attributeFilter: ['class', 'data-vscode-theme-id'] })

window.addEventListener('message', ({ data: m }: MessageEvent<HostMessage>) => {
  switch (m.type) {
    case 'start': active?.dispose(); active = start(m); break
    case 'output':
      if (active?.tab === m.tab) active.output.write(decoder.decode(m.data))
      break
    case 'focus': active?.focus(); break
    case 'ended': {
      const restart = document.createElement('button')
      restart.textContent = m.restart
      restart.onclick = () => api.postMessage({ type: 'restart' })
      ended.replaceChildren(m.label, restart)
      ended.hidden = false
      restart.focus()
      break
    }
  }
})
api.postMessage({ type: 'ready' })
