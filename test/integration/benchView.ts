import { createTerminal, mount, writer } from '../../webview/screen'

declare function acquireVsCodeApi(): { postMessage(message: unknown): void }
const api = acquireVsCodeApi()
let term: ReturnType<typeof createTerminal>
let output: ReturnType<typeof writer>
let start = 0
let timer: number
let samples: number[] = []
const send = (message: unknown) => api.postMessage(message)
window.addEventListener('message', ({ data: m }) => {
  if (m.type === 'init') {
    output?.dispose()
    term?.dispose()
    clearInterval(timer)
    start = 0
    samples = []
    const root = document.getElementById('terminal')!
    root.replaceChildren()
    term = createTerminal({ cols: 98, rows: 49, renderer: 'dom', scrollback: m.lines })
    mount(term, root, 'dom')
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
