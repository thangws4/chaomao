import { screen, writer } from '../../webview/screen'

declare function acquireVsCodeApi(): { postMessage(message: unknown): void }
const api = acquireVsCodeApi()
let term: ReturnType<typeof screen>
let output: ReturnType<typeof writer>
let start = 0
let timer: number
let samples: number[] = []
const send = (message: unknown) => api.postMessage(message)
window.addEventListener('message', ({ data: m }) => {
  if (m.type === 'hidden') hidden(m)
  else if (m.type === 'init') {
    output?.dispose()
    term?.dispose()
    clearInterval(timer)
    start = 0
    samples = []
    const root = document.getElementById('terminal')!
    root.replaceChildren()
    term = screen(root, { cols: 98, rows: 49, renderer: 'dom', scrollback: m.lines })
    term.onData(data => {
      start = performance.now()
      send({ data })
    })
    output = writer(term, units => send({ units }))
    send({ ready: true })
  } else if (m.type === 'go') {
    timer = window.setInterval(() => {
      if (!start) term.input('Z', true)
    }, 25)
  } else if (m.type === 'output') {
    const text = new TextDecoder().decode(m.data)
    if (text.includes('\ufffd')) throw new Error('Invalid UTF-8')
    const echo = text.includes('Z')
    output.write(text, () => {
      if (echo && start) {
        samples.push(performance.now() - start)
        start = 0
        if (samples.length === 201) send({ enough: true })
      }
    })
  } else {
    clearInterval(timer)
    send({ samples })
  }
})
send({ loaded: true })

// C6–C8 exercise several independent one-tab cores in the same retained view.
// No production tab management is required for this load test.
function newScreen(index: number, scrollback: number) {
  const root = document.createElement('div')
  document.getElementById('terminal')!.appendChild(root)
  const terminal = screen(root, { cols: 98, rows: 49, renderer: 'dom', scrollback })
  root.hidden = index !== 0
  const sink = writer(terminal, units => send({ index, units }))
  return { terminal, sink }
}
const screens: ReturnType<typeof newScreen>[] = []
function hidden(m: { action: string, lines: number, index: number, data: ArrayBuffer }) {
  if (m.action === 'add') {
    screens.push(newScreen(screens.length, m.lines))
    send({ count: screens.length })
  } else if (m.action === 'write') {
    screens[m.index].sink.write(new TextDecoder().decode(m.data))
  } else if (m.action === 'inspect') {
    const states = screens.map(({ terminal }, index) => {
      const buffer = terminal.buffer.active
      const viewport = Array.from({ length: terminal.rows }, (_, i) =>
        buffer.getLine(buffer.baseY + i)?.translateToString(true)).join('\n')
      let paste = ''
      const listener = terminal.onData(value => { paste += value })
      terminal.paste('a\nb')
      listener.dispose()
      return { lines: buffer.baseY, marker: viewport.includes('END-' + index),
        alt: buffer.type, modes: terminal.modes, paste }
    })
    send({ states })
  }
}
