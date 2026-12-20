export type Renderer = 'auto' | 'webgl' | 'dom'
export interface Dimensions { cols: number, rows: number }

export type HostMessage =
  | ({ type: 'start', tab: string, reference?: string, renderer: Renderer, scrollback: number, snapshot: string } & Dimensions)
  | { type: 'output', tab: string, data: ArrayBuffer }
  | { type: 'focus' }
  | { type: 'ended', label: string, restart: string }

export type ClientMessage = { type: 'ready' | 'restart' }
  | { type: 'input', tab: string, data: string }
  | { type: 'ack', tab: string, units: number }
  | ({ type: 'resize', tab: string } & Dimensions)

export function valid(message: unknown, active?: string): message is ClientMessage {
  if (!message || typeof message !== 'object') return false
  const m = message as Partial<ClientMessage>
  if (m.type === 'ready' || m.type === 'restart') return true
  if (!active || !('tab' in m) || m.tab !== active) return false
  switch (m.type) {
    case 'input': return typeof m.data === 'string' && m.data.length > 0 && m.data.length <= 65536
    case 'ack': return Number.isSafeInteger(m.units) && !!m.units && m.units > 0
    case 'resize': return Number.isInteger(m.cols) && !!m.cols && m.cols >= 2 && m.cols <= 512 &&
      Number.isInteger(m.rows) && !!m.rows && m.rows >= 1 && m.rows <= 256
    default: return false
  }
}
