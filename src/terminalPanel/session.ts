import { randomUUID } from 'node:crypto'
import { OutputFlow } from './flow'
import { killPty } from './processTree'
import type { Pty } from './ptyHost'
import type { ClientMessage, HostMessage, Renderer } from './protocol'

export const initialSize = { cols: 80, rows: 24 }

export class Session {
  private readonly flow: OutputFlow
  private readonly listeners
  private readonly encoder = new TextEncoder()
  private tab?: string
  private size = initialSize
  private closed = false
  private exited = false
  private stopping?: Promise<void>
  private exit!: () => void
  private readonly done = new Promise<void>(resolve => { this.exit = resolve })
  private launched = false

  constructor(readonly owner: string, private readonly pty: Pty, private readonly marker: string,
    private readonly command: string, private readonly scrollback: number, private readonly renderer: Renderer,
    private readonly post: (message: HostMessage) => void, ended: () => void, cliEnded: () => void) {
    this.flow = new OutputFlow(pty, data => {
      if (this.tab) post({ type: 'output', tab: this.tab, data: this.encoder.encode(data).buffer })
    }, this.size.cols, this.size.rows, scrollback)
    this.flow.detach()
    let tail = ''
    let watching = true
    const completion = '\x1b]633;D\x07'
    this.listeners = [
      pty.onData(data => {
        if (watching && this.launched) {
          const chunk = tail + data
          if (chunk.includes(completion)) {
            watching = false
            cliEnded()
          }
          tail = chunk.slice(1 - completion.length)
        }
        this.flow.push(data)
      }),
      pty.onExit(() => {
        this.exited = true
        this.exit()
        if (!this.closed) {
          this.flow.flush()
          ended()
        }
      })
    ]
  }

  detach() {
    this.tab = undefined
    this.flow.detach()
  }

  attach() {
    const tab = this.tab = randomUUID()
    this.flow.restore(snapshot => {
      if (this.tab === tab) this.post({
        type: 'start', tab, snapshot, ...this.size, scrollback: this.scrollback, renderer: this.renderer
      })
    })
  }

  get active() { return this.tab }

  receive(m: ClientMessage) {
    if (this.closed || this.exited || !('tab' in m) || m.tab !== this.tab) return
    switch (m.type) {
      case 'ack': this.flow.ack(m.units); break
      case 'input':
        if (this.launched) {
          this.flow.input()
          this.pty.write(m.data)
        }
        break
      case 'resize':
        if (this.size.cols !== m.cols || this.size.rows !== m.rows) {
          this.pty.resize(m.cols, m.rows)
          this.flow.resize(m.cols, m.rows)
          this.size = { cols: m.cols, rows: m.rows }
        }
        if (!this.launched) {
          this.launched = true
          this.pty.write(this.command + '\r')
        }
        break
    }
  }

  stop() { return this.stopping ??= this.terminate() }

  private async terminate() {
    this.closed = true
    this.tab = undefined
    this.listeners[0].dispose()
    this.flow.dispose()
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
