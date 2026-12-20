import { Terminal } from '@xterm/headless'
import { SerializeAddon } from '@xterm/addon-serialize'
import { Unicode11Addon } from '@xterm/addon-unicode11'

// The circular buffer stores parsed cells. Eviction never splits a glyph or CSI.
export class Replay {
  private readonly terminal: Terminal
  private readonly serializer = new SerializeAddon()
  private onNormal?: () => void
  private cursorHidden = false
  private mouseSgr = false
  private readonly tail: { text: string, lines: number }[] = []
  private units = 0
  private lines = 0
  private fullRegion = true
  private barrier = 0
  private afterEscape = false

  constructor(cols: number, rows: number, scrollback: number) {
    const term = this.terminal = new Terminal({ allowProposedApi: true, cols, rows, scrollback, logLevel: 'off' })
    term.loadAddon(new Unicode11Addon())
    term.unicode.activeVersion = '11'
    term.loadAddon(this.serializer)
    term.buffer.onBufferChange(buffer => {
      if (buffer.type !== 'normal' || !this.onNormal) return
      queueMicrotask(this.onNormal)
      this.onNormal = undefined
    })
    // SerializeAddon 0.13 omits these two DEC private modes.
    for (const final of ['h', 'l']) {
      term.parser.registerCsiHandler({ prefix: '?', final }, params => {
        if (params.includes(25)) this.cursorHidden = final === 'l'
        if (params.includes(1006)) this.mouseSgr = final === 'h'
        return false
      })
    }
    term.parser.registerCsiHandler({ final: 'r' }, params => {
      this.fullRegion = !params[0] && !params[1]
      return false
    })
    term.parser.registerEscHandler({ final: 'c' }, () => {
      this.mouseSgr = this.cursorHidden = false
      this.fullRegion = true
      return false
    })
  }

  // A flood of plain CRLF lines overwrites the entire screen and scrollback.
  // Defer at most 1 MiB of those lines, evict only wholly superseded chunks.
  // Drain before control sequences, a snapshot, or a change of geometry.
  write(data: string, done: () => void) {
    const bulk = data.length >= 4096 || (this.tail.length > 0 && this.tail.length < 512)
    if (data && bulk && !this.barrier && !this.afterEscape && this.fullRegion &&
        !/[^ -~\r\n]/.test(data)) {
      let lines = 0
      for (let i = data.indexOf('\r\n'); i !== -1; i = data.indexOf('\r\n', i + 2)) lines++
      this.tail.push({ text: data, lines })
      this.lines += lines
      this.units += data.length
      const limit = this.terminal.rows + (this.terminal.options.scrollback ?? 0) + 1
      while (this.lines - this.tail[0].lines >= limit) {
        const first = this.tail.shift()!
        this.lines -= first.lines
        this.units -= first.text.length
      }
      if (this.units <= 1024 * 1024) return done()
      let oldest = ''
      while (this.units > 1024 * 1024) {
        const chunk = this.tail.shift()!
        this.lines -= chunk.lines
        this.units -= chunk.text.length
        oldest += chunk.text
      }
      this.terminal.write(oldest, done)
      return
    }
    // The final byte of an escape can be printable ASCII at the start
    // of the next chunk. Let xterm consume that chunk before trimming.
    const sync = !data || this.afterEscape
    if (data) this.afterEscape = /[\x1b\x9b]/.test(data)
    if (this.tail.length) data = this.drain() + data
    // A queued CSI may change the scroll region. Don't evict any plain
    // text behind it until the parser has seen the preceding controls.
    if (!sync && !this.afterEscape) {
      this.terminal.write(data, done)
      return
    }
    this.barrier++
    this.terminal.write(data, () => { this.barrier--; done() })
  }

  private drain() {
    const text = this.tail.map(chunk => chunk.text).join('')
    this.units = this.lines = this.tail.length = 0
    return text
  }
  resize(cols: number, rows: number) {
    this.write('', () => this.terminal.resize(cols, rows))
  }
  snapshot(onNormal?: () => void) {
    // Alternate screens cannot scroll into the shell history. Keep that
    // history in the host and reattach it when the CLI returns to normal.
    const buffer = this.terminal.buffer
    this.onNormal = buffer.active.type === 'alternate' && buffer.normal.baseY > 1000 ? onNormal : undefined
    return this.serializer.serialize(this.onNormal ? { scrollback: 0 } : undefined) +
      (this.cursorHidden ? '\x1b[?25l' : '') + (this.mouseSgr ? '\x1b[?1006h' : '')
  }
  dispose() { this.terminal.dispose() }
}
