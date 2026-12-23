import { useEffect, useState } from 'preact/hooks'
import type { ClientMessage, Strings } from '../../src/chat/protocol'
import type { ProviderId } from '../../src/core/types'
import { Glyph } from './glyph'

type RecentModels = Partial<Record<ProviderId, string[]>> & { where?: 'editor' | 'window' }
declare function acquireVsCodeApi(): {
  postMessage(message: ClientMessage): void
  getState(): RecentModels | undefined
  setState(state: RecentModels): void
}
const api = acquireVsCodeApi()
export const send = (message: ClientMessage) => api.postMessage(message)
/** A time of today as 14:30, and another day as Mon 14:30. */
export function clock(time: number) {
  const date = new Date(time)
  return date.toLocaleString('en', { ...(date.toDateString() !== new Date().toDateString() && { weekday: 'short' }), hour: '2-digit', minute: '2-digit', hour12: false })
}

export function rememberPlace(where: 'editor' | 'window') {
  api.setState({ ...api.getState(), where })
}

export function recentModels(provider: ProviderId): readonly string[] {
  return api.getState()?.[provider] ?? []
}

export function rememberModel(provider: ProviderId, model: string) {
  const recent = recentModels(provider)
  if (recent[0] === model) return
  api.setState({ ...api.getState(), [provider]: [model, ...recent.filter(id => id !== model).slice(0, 3)] })
}
export let t: Strings
export function localize(strings: Strings) { t = strings }

export function Icon({ name }: { name: string }) {
  return <i aria-hidden="true" class={'codicon codicon-' + name}/>
}

export function format(template: string, ...values: (string | number)[]) {
  return template.replace(/\{(\d+)\}/g, (_, i) => String(values[i]))
}

export function duration(seconds: number) {
  return seconds < 1 ? '' : seconds < 60 ? format(t.seconds, seconds) :
    format(t.minutes, Math.floor(seconds / 60), String(seconds % 60).padStart(2, '0'))
}

export function Chevron({ open }: { open: boolean }) {
  return <Glyph name={open ? 'down' : 'right'}/>
}

export function useClock(active: boolean) {
  const [, tick] = useState(0)
  useEffect(() => {
    if (!active) return
    const timer = setInterval(() => tick(n => n + 1), 1000)
    return () => clearInterval(timer)
  }, [active])
}
