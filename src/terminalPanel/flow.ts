import type { Pty } from './ptyHost'
import { Replay } from './replay'

export const batch = 32 * 1024
export const high = 4 * batch
export const low = batch

// Both consumers must catch up. Counting the slowest avoids an unbounded
// headless write queue even when the webview renders much faster.
export class OutputFlow {
  private pending = ''
  private sent = 0
  private parsing = 0
  private paused = false
  private timer?: NodeJS.Timeout
  private interactive = false
  private echo?: number
  private remaining = 0
  private detached = false
  private restoring = false
  private generation = 0
  private disposed = false
  private readonly ring: Replay

  constructor(private readonly pty: Pick<Pty, 'pause' | 'resume'>,
    private readonly send: (data: string, skip?: number, limit?: number) => void, cols: number, rows: number, scrollback: number) {
    this.ring = new Replay(cols, rows, scrollback)
  }

  get backlog() { return this.pending.length + Math.max(this.sent, this.parsing) }

  private regulate() {
    if (this.disposed) return
    if (!this.paused && (this.restoring || this.backlog > high)) {
      this.paused = true
      this.pty.pause()
    } else if (this.paused && !this.restoring && this.backlog < low) {
      this.paused = false
      this.pty.resume()
    }
  }

  input(data?: string) {
    this.interactive = true
    // Flush on a single printable keystroke's echo, even if it arrives
    // behind a full pipe. Never retain clipboard or command strings.
    this.echo = data?.length === 1 && /^[ -~]$/.test(data) ? data.charCodeAt(0) : undefined
    this.remaining = high + batch
  }

  push(data: string) {
    if (this.disposed) return
    const echoed = this.echo !== undefined && data.includes(String.fromCharCode(this.echo))
    if (this.echo !== undefined) {
      this.remaining -= data.length
      if (echoed || this.remaining <= 0) this.echo = undefined
    }
    this.pending += data
    if (/[\ud800-\udbff]$/.test(this.pending)) return
    // While a complete batch awaits ACK, use the remaining window for
    // one frame. The 16 ms deadline and high/low watermarks still apply.
    const congested = this.sent >= batch && !this.detached
    if (echoed || this.pending.length >= (congested ? 3 * batch : batch) || this.backlog > high ||
        (this.interactive && this.pending.length < 4096)) this.flush(echoed ? data.length : 0)
    else this.timer ??= setTimeout(() => this.flush(), 16)
    this.regulate()
  }

  flush(protectTail = 0) {
    clearTimeout(this.timer)
    this.timer = undefined
    this.interactive = false
    // A timer or reload can fire between the two halves of a surrogate.
    const split = /[\ud800-\udbff]$/.test(this.pending)
    const data = split ? this.pending.slice(0, -1) : this.pending
    this.pending = split ? this.pending.slice(-1) : ''
    if (!data) return
    const skip = this.sent && !this.detached ? Math.min(data.length - protectTail, this.ring.superseded(data)) : 0
    const limit = skip ? this.ring.lineLimit : undefined
    this.parsing += data.length
    this.ring.write(data, () => {
      this.parsing -= data.length
      this.regulate()
    })
    if (!this.restoring && !this.detached) {
      this.sent += data.length
      if (skip) this.send(data, skip, limit)
      else this.send(data)
    }
  }

  ack(units: number) {
    if (!Number.isSafeInteger(units) || units < 1 || units > this.sent) return
    this.sent -= units
    this.regulate()
  }

  // With no renderer there is no outstanding ACK. Headless parsing still
  // participates in backpressure and is the source for the next attachment.
  detach() {
    this.detached = true
    this.generation++
    this.sent = 0
    this.restoring = false
    this.regulate()
  }

  restore(sendSnapshot: (data: string) => void, onNormal?: () => void) {
    const generation = ++this.generation
    this.detached = false
    this.restoring = true
    this.sent = 0
    this.regulate()
    this.flush()
    this.ring.write('', () => {
      if (this.disposed || generation !== this.generation) return
      this.restoring = false
      sendSnapshot(this.ring.snapshot(onNormal && (() => {
        if (!this.disposed && generation === this.generation) onNormal()
      })))
      this.regulate()
    })
  }

  clear() { this.flush(); this.ring.clear() }

  setScrollback(lines: number) { this.ring.setScrollback(lines) }

  resize(cols: number, rows: number) { this.ring.resize(cols, rows) }

  // Called only after the data listener is removed. Drain the parser without
  // pausing a PTY which might already have exited.
  finish(save: (snapshot: string) => void) {
    this.detached = true
    this.generation++
    this.disposed = true
    if (this.paused) this.pty.resume()
    this.flush()
    this.ring.write('', () => {
      try { save(this.ring.snapshot()) }
      finally { this.ring.dispose() }
    })
  }

  dispose() {
    this.disposed = true
    clearTimeout(this.timer)
    if (this.paused) this.pty.resume()
    this.ring.dispose()
  }
}
