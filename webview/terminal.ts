import { controls } from './controls'
import { FitAddon } from '@xterm/addon-fit'
import { createTerminal, mount, theme, writer } from './screen'
import { bars } from './terminalBar'
import { nextTab, persist } from '../src/terminalPanel/state'
import { safeSkip, type ClientMessage, type HostMessage, type Model, type Preferences } from '../src/terminalPanel/protocol'

declare function acquireVsCodeApi(): {
  postMessage(message: ClientMessage): void
  setState(state: ReturnType<typeof persist>): void
}
export const api = acquireVsCodeApi()
const root = document.getElementById('terminal')!
let options: Preferences
let model: Model | undefined
let init: Extract<HostMessage, { type: 'init' }> | undefined
function render() {
  if (model && init) bars(model, init.strings, init.language, m => api.postMessage(m))
}
window.setInterval(render, 30000)
const decoder = new TextDecoder('utf8', { ignoreBOM: true })
export let active: ReturnType<typeof start> | undefined

function start(m: Extract<HostMessage, { type: 'start' }>) {
  root.replaceChildren()
  const { tab, epoch } = m
  const term = createTerminal(m)
  const configure = (previous?: Preferences) => {
    const { accessibility, ...settings } = options
    // Don't clobber a cursor shape set by a TUI on an unrelated edit.
    const changed = Object.fromEntries(Object.entries(settings).filter(([key, value]) =>
      key !== 'keys' && previous?.[key as keyof Preferences] !== value))
    term.options = { ...changed, screenReaderMode: accessibility === 'on' ||
      (accessibility === 'auto' && document.body.classList.contains('vscode-using-screen-reader')) }
  }
  configure()
  const cleanup = controls(root, term, m, init!.strings, () => options, message => api.postMessage(message))
  term.options.disableStdin = !!m.readOnly
  const fit = new FitAddon()
  term.loadAddon(fit)
  const output = writer(term, units => api.postMessage({ type: 'ack', tab, epoch, units }))
  const resize = () => {
    if (!root.clientWidth || !root.clientHeight) return
    const size = fit.proposeDimensions()
    if (!size) return
    const cols = Math.min(512, size.cols), rows = Math.min(256, size.rows)
    term.resize(cols, rows)
    if (!m.readOnly) api.postMessage({ type: 'resize', tab, epoch, cols, rows })
  }
  const observer = new ResizeObserver(resize)
  let mounted = false
  term.onData(data => {
    if (!mounted || m.readOnly) return
    while (data.length) {
      let n = Math.min(65536, data.length)
      if (n < data.length && /[\ud800-\udbff]/.test(data[n-1])) n--
      api.postMessage({ type: 'input', tab, epoch, data: data.slice(0, n) })
      data = data.slice(n)
    }
  })
  const focus = () => {
    if (mounted && !document.activeElement?.closest('.find,.context')) term.focus()
  }
  let disposed = false
  term.write(decoder.decode(m.snapshot), () => {
    if (disposed) return
    mount(term, root, m.renderer)
    mounted = true
    term.textarea?.setAttribute('aria-label', 'Agent Terminal')
    if (document.activeElement?.getAttribute('role') === 'tab') document.querySelector<HTMLElement>('[aria-selected=true]')?.focus()
    observer.observe(root)
    resize()
    if (document.activeElement?.getAttribute('role') !== 'tab') focus()
  })
  return {
    term, tab, epoch, output, focus, configure, resize, readOnly: m.readOnly,
    dispose() {
      disposed = true
      cleanup()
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
const themeObserver = new MutationObserver(() => {
  if (active) {
    active.term.options.theme = theme()
    active.configure(options)
  }
})
themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] })
themeObserver.observe(document.body, { attributes: true, attributeFilter: ['class', 'data-vscode-theme-id'] })

window.addEventListener('keydown', e => {
  if (!model?.active || !e.ctrlKey || !['PageUp', 'PageDown'].includes(e.key)) return
  e.preventDefault()
  e.stopPropagation()
  const tab = nextTab(model.tabs.map(t => t.tab), model.active, e.key === 'PageDown' ? 1 : -1)
  if (tab) api.postMessage({ type: 'select', tab })
}, true)

window.addEventListener('message', ({ data: m }: MessageEvent<HostMessage>) => {
  switch (m.type) {
    case 'init': init = m; break
    case 'settings': {
      const old = options
      options = m.preferences
      active?.configure(old)
      active?.resize()
      break
    }
    case 'paste':
      if (active?.tab === m.tab && active.epoch === m.epoch) active.term.paste(m.data)
      break
    case 'model': {
      const changed = model?.active !== m.active
      model = m
      if (changed || (!active?.readOnly && !m.tabs.find(t => t.tab === m.active)?.live)) {
        active?.dispose()
        active = undefined
        root.replaceChildren()
      }
      api.setState(persist(m))
      render()
      if (changed) document.querySelector('[aria-selected="true"]')?.scrollIntoView({ inline: 'nearest' })
      break
    }
    case 'start':
      if (m.tab !== model?.active) return
      active?.dispose()
      active = start(m)
      break
    case 'output':
      if (active?.tab === m.tab && active.epoch === m.epoch) {
        const term = active.term
        const skip = m.skip && !term.hasSelection() && !term.options.screenReaderMode &&
          term.buffer.active.type === 'normal' && term.buffer.active.viewportY === term.buffer.active.baseY
          ? safeSkip(m.skip, m.limit ?? 0, term.rows, term.options.scrollback ?? 0) : 0
        active.output.write(decoder.decode(m.data), undefined, skip)
      }
      break
    case 'focus': active?.focus(); break
  }
})
api.postMessage({ type: 'ready' })
