import { Terminal, type ITheme } from '@xterm/xterm'
import { Unicode11Addon } from '@xterm/addon-unicode11'
import { WebglAddon } from '@xterm/addon-webgl'
import type { Dimensions, Renderer } from '../src/terminalPanel/protocol'
import '@xterm/xterm/css/xterm.css'
import './terminal.css'

export function theme(): ITheme {
  const style = getComputedStyle(document.body)
  const value = (key: string) => style.getPropertyValue('--vscode-' + key).trim() || undefined
  const colors = ['Black', 'Red', 'Green', 'Yellow', 'Blue', 'Magenta', 'Cyan', 'White']
  const ansi = colors.concat(colors.map(c => 'Bright' + c))
  return {
    background: value('terminal-background') ?? value('editor-background'),
    foreground: value('terminal-foreground') ?? value('editor-foreground'),
    cursor: value('terminalCursor-foreground'), cursorAccent: value('terminalCursor-background'),
    selectionBackground: value('terminal-selectionBackground'),
    ...Object.fromEntries(ansi.map(c => [c[0].toLowerCase() + c.slice(1), value('terminal-ansi' + c)]))
  }
}

export function createTerminal(options: Dimensions & { renderer: Renderer, scrollback: number }) {
  const term = new Terminal({
    allowProposedApi: true, cols: options.cols, rows: options.rows, scrollback: options.scrollback,
    theme: theme(), fontFamily: getComputedStyle(document.body).getPropertyValue('--vscode-editor-font-family').trim(),
    logLevel: 'off', linkHandler: { activate: () => {} }
  })
  term.loadAddon(new Unicode11Addon())
  term.unicode.activeVersion = '11'
  return term
}

export function mount(term: Terminal, root: HTMLElement, renderer: Renderer) {
  term.open(root)
  if (renderer !== 'dom') {
    let addon: WebglAddon | undefined
    try {
      if (typeof WebGL2RenderingContext !== 'undefined') {
        const gpu = addon = new WebglAddon()
        gpu.onContextLoss(() => gpu.dispose())
        term.loadAddon(gpu)
      }
    } catch {
      addon?.dispose()
      root.querySelector('.xterm-link-layer')?.remove()
    }
  }
}

export function writer(term: Terminal, ack: (units: number) => void) {
  let units = 0
  let frame = 0
  let timer = 0
  const flush = () => {
    cancelAnimationFrame(frame)
    clearTimeout(timer)
    frame = 0
    if (units) ack(units)
    units = 0
  }
  let disposed = false
  return {
    write(data: string, done?: () => void) {
      term.write(data, () => {
        if (disposed) return
        units += data.length
        if (units >= 8192) flush()
        else if (!frame) {
          frame = requestAnimationFrame(flush)
          timer = window.setTimeout(flush, 32)
        }
        done?.()
      })
    },
    dispose() {
      disposed = true
      cancelAnimationFrame(frame)
      clearTimeout(timer)
    }
  }
}
