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
      ready: text.includes('BEGIN-' + m.index), alt: buffer.type, modes: term.modes, paste }
    const report: (message: typeof result) => void = api.postMessage as (message: unknown) => void
    report(result)
  })
})
