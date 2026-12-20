import { Terminal } from '@xterm/headless'
import { SerializeAddon } from '@xterm/addon-serialize'
import { Unicode11Addon } from '@xterm/addon-unicode11'

// The circular buffer stores parsed cells. Eviction never splits a glyph or CSI.
export class Replay {
  private readonly terminal: Terminal
  private readonly serializer = new SerializeAddon()
  private onNormal?: () => void
  private cursorHidden = false
  private readonly mouse = new Set<number>()
  private cursorShape?: number
  private blink?: boolean
  private readonly margins = new Map<string, [number, number]>()
  private readonly tail: { text: string, lines: number }[] = []
  private units = 0
  private lines = 0
  private get fullRegion() { return !this.margins.has(this.terminal.buffer.active.type) }
  private barrier = 0
  private afterEscape = false
  private stringControl = ''
  private splitEscape = false

  constructor(cols: number, rows: number, scrollback: number) {
    const term = this.terminal = new Terminal({ allowProposedApi: true, cols, rows, scrollback, logLevel: 'off' })
    term.loadAddon(new Unicode11Addon())
    term.unicode.activeVersion = '11'
    term.loadAddon(this.serializer)
    term.buffer.onBufferChange(buffer => {
      if (buffer.type !== 'normal') return
      // xterm clears the alternate buffer when returning to the shell.
      this.margins.delete('alternate')
      if (!this.onNormal) return
      queueMicrotask(this.onNormal)
      this.onNormal = undefined
    })
    // SerializeAddon omits cursor appearance, margins and mouse encodings.
    for (const final of ['h', 'l']) {
      term.parser.registerCsiHandler({ prefix: '?', final }, params => {
        if (params.includes(25)) this.cursorHidden = final === 'l'
        if (params.includes(12)) this.blink = final === 'h'
        for (const mode of params) {
          if (mode !== 1005 && mode !== 1006 && mode !== 1015 && mode !== 1016) continue
          // Resetting either SGR encoding restores DEFAULT in xterm.
          if (mode === 1006 || mode === 1016) {
            this.mouse.delete(1006)
            this.mouse.delete(1016)
          }
          if (final === 'h') this.mouse.add(mode)
          else this.mouse.delete(mode)
        }
        return false
      })
    }
    term.parser.registerCsiHandler({ intermediates: ' ', final: 'q' }, params => {
      const shape = Number(params[0])
      if (shape >= 0 && shape <= 6) {
        this.cursorShape = shape
        this.blink = undefined
      }
      return false
    })
    term.parser.registerCsiHandler({ final: 'r' }, params => {
      const top = Number(params[0]) || 1
      const bottom = Math.min(Number(params[1]) || term.rows, term.rows)
      const key = term.buffer.active.type
      if (top === 1 && bottom === term.rows) this.margins.delete(key)
      else if (bottom > top) this.margins.set(key, [top, bottom])
      return false
    })
    term.parser.registerCsiHandler({ intermediates: '!', final: 'p' }, () => {
      this.cursorHidden = false
      this.margins.delete(term.buffer.active.type)
      return false
    })
    term.parser.registerEscHandler({ final: 'c' }, () => {
      this.mouse.clear()
      this.cursorHidden = false
      this.margins.clear()
      return false
    })
  }

  get lineLimit() { return this.terminal.rows + (this.terminal.options.scrollback ?? 0) + 1 }

  // Only a complete normal-buffer frame can supersede an earlier one.
  // Require two consecutive parsed ASCII bursts. Leave a full extra CRLF
  // before the retained history so a partial first line cannot survive.
  superseded(data: string) {
    const term = this.terminal
    const limit = this.lineLimit
    if (!this.tail.length || this.barrier || this.afterEscape || !this.fullRegion ||
        term.buffer.active.type !== 'normal' || data.length < limit * 2 || /[^ -~\r\n]/.test(data)) return 0
    let end = data.length
    for (let i = 0; i <= limit; i++) {
      end = data.lastIndexOf('\r\n', end - 2)
      if (end <= 0) return 0
    }
    return end + 2
  }

  // OSC/DCS payloads can span many printable chunks. Never count their
  // CRLF pairs as screen lines. ESC by itself can straddle two PTY reads.
  private trackControls(data: string) {
    const chunk = this.splitEscape ? '\x1b' + data : data
    this.splitEscape = data.endsWith('\x1b')
    for (const match of chunk.matchAll(/\x1b[\]PX^_]?|[\x07\x18\x1a\x90\x98\x9c-\x9f]/g)) {
      const code = match[0]
      if (code === '\x07' && this.stringControl !== 'osc') continue
      if (code === '\x1b]' || code === '\x9d') this.stringControl = 'osc'
      else if (code.length === 2 || /[\x90\x98\x9e\x9f]/.test(code)) this.stringControl = 'other'
      else this.stringControl = ''
    }
    this.afterEscape = !!this.stringControl || /[\x1b\x80-\x9f]/.test(data)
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
      const limit = this.lineLimit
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
    if (data) this.trackControls(data)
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
  clear() {
    this.write('', () => this.terminal.clear())
  }
  setScrollback(lines: number) {
    this.write('', () => { this.terminal.options.scrollback = lines })
  }
  resize(cols: number, rows: number) {
    this.write('', () => {
      this.margins.clear()
      this.terminal.resize(cols, rows)
    })
  }
  snapshot(onNormal?: () => void) {
    // Alternate screens cannot scroll into the shell history. Keep that
    // history in the host and reattach it when the CLI returns to normal.
    const buffer = this.terminal.buffer
    this.onNormal = buffer.active.type === 'alternate' && (buffer.normal.baseY > 1000 || this.margins.has('normal')) ? onNormal : undefined
    let result = this.serializer.serialize(this.onNormal ? { scrollback: 0 } : undefined)
    const region = this.margins.get(buffer.active.type)
    if (region) {
      // DECSTBM homes the cursor. Reposition without touching DECSC.
      const row = buffer.active.cursorY + 1 - (this.terminal.modes.originMode ? region[0] - 1 : 0)
      result += `\x1b[${region.join(';')}r\x1b[${row};${buffer.active.cursorX + 1}H`
    }
    if (this.cursorShape !== undefined) result += `\x1b[${this.cursorShape} q`
    if (this.blink !== undefined) result += '\x1b[?12' + (this.blink ? 'h' : 'l')
    if (this.cursorHidden) result += '\x1b[?25l'
    for (const mode of this.mouse) result += `\x1b[?${mode}h`
    return result
  }
  dispose() { this.terminal.dispose() }
}
