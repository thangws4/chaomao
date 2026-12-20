import { randomUUID } from 'node:crypto'
import { OutputFlow } from './flow'
import { interruptPty, killPty } from './processTree'
import type { Pty } from './ptyHost'
import type { Channel, ClientMessage, Frame, HostMessage, Renderer } from './protocol'

export const initialSize = { cols: 80, rows: 24 }

export class Session {
  private readonly flow: OutputFlow
  private readonly listeners
  private readonly encoder = new TextEncoder()
  private channel?: Channel
  private interruptTimer?: NodeJS.Timeout
  private completed = false
  private size = initialSize
  private closed = false
  private exited = false
  private stopping?: Promise<void>
  private exit!: () => void
  private readonly done = new Promise<void>(resolve => { this.exit = resolve })
  private launched = false

  constructor(readonly tab: string, private readonly pty: Pty, private readonly marker: string,
    private readonly waitForSize: boolean, private scrollback: number, private readonly renderer: Renderer,
    private readonly post: (message: HostMessage) => void, private readonly ended: (code: number) => void, cliEnded: (code: number) => void) {
    this.launched = !waitForSize
    this.flow = new OutputFlow(pty, (data, skip, limit) => {
      if (this.channel) post({ type: 'output', ...this.channel, skip, limit, data: this.encoder.encode(data).buffer })
    }, this.size.cols, this.size.rows, scrollback)
    this.flow.detach()
    let tail = ''
    const completion = /\x1b\]633;D;(-?\d{1,10})\x07/
    this.listeners = [
      pty.onData(data => {
        if (!this.completed && this.launched) {
          const chunk = tail + data
          const match = completion.exec(chunk)
          if (match) {
            this.completed = true
            clearTimeout(this.interruptTimer)
            cliEnded(Number(match[1]))
          }
          tail = chunk.slice(-40)
        }
        this.flow.push(data)
      }),
      pty.onExit(({ exitCode, signal }) => {
        clearTimeout(this.interruptTimer)
        this.exited = true
        this.exit()
        if (!this.closed) {
          this.flow.flush()
          this.ended(signal ? 128 + signal : exitCode)
        }
      })
    ]
  }

  setScrollback(lines: number) {
    if (this.scrollback === lines) return
    this.scrollback = lines
    this.flow.setScrollback(lines)
  }

  detach() {
    this.channel = undefined
    this.flow.detach()
  }

  private frame(channel: Channel, snapshot: string): Frame {
    return { type: 'start', ...channel, snapshot: this.encoder.encode(snapshot).buffer,
      ...this.size, scrollback: this.scrollback, renderer: this.renderer }
  }

  attach() {
    const channel = this.channel = { tab: this.tab, epoch: randomUUID() }
    this.flow.restore(snapshot => {
      if (this.channel === channel) this.post(this.frame(channel, snapshot))
    }, () => this.attach())
  }

  get active() { return this.channel }

  launch() {
    if (this.launched || this.closed || this.exited) return
    this.launched = true
    if (this.waitForSize) this.pty.write('\r')
  }

  interrupt() {
    if (this.closed || this.exited || this.completed || this.interruptTimer) return
    const running = () => !this.closed && !this.exited && !this.completed
    void interruptPty(this.pty, running).catch(() => { if (running()) this.ended(130) })
    this.interruptTimer = setTimeout(() => { if (running()) this.ended(130) }, 1500)
  }

  receive(m: ClientMessage) {
    if (this.closed || this.exited || !('epoch' in m) || m.tab !== this.tab || m.epoch !== this.channel?.epoch) return
    switch (m.type) {
      case 'clear': this.flow.clear(); break
      case 'ack': this.flow.ack(m.units); break
      case 'input':
        if (this.launched) {
          this.flow.input(m.data)
          this.pty.write(m.data)
        }
        break
      case 'resize':
        if (this.size.cols !== m.cols || this.size.rows !== m.rows) {
          this.pty.resize(m.cols, m.rows)
          this.flow.resize(m.cols, m.rows)
          this.size = { cols: m.cols, rows: m.rows }
        }
        this.launch()
        break
    }
  }

  stop(save?: (frame: Frame) => void) { return this.stopping ??= this.terminate(save) }

  private async terminate(save?: (frame: Frame) => void) {
    clearTimeout(this.interruptTimer)
    this.closed = true
    this.channel = undefined
    this.listeners[0].dispose()
    if (save) this.flow.finish(snapshot => {
      save({ ...this.frame({ tab: this.tab, epoch: randomUUID() }, snapshot), readOnly: true })
    })
    else this.flow.dispose()
    let timer: NodeJS.Timeout | undefined
    try {
      await killPty(this.pty, this.marker, () => this.exited)
      await Promise.race([this.done, new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Chưa đóng được PTY')), 2000)
      })])
    } finally {
      clearTimeout(timer)
      this.listeners[1].dispose()
    }
  }
}
