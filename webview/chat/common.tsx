import type { ClientMessage, Strings } from '../../src/chat/protocol'

declare function acquireVsCodeApi(): {
  postMessage(message: ClientMessage): void
}
const api = acquireVsCodeApi()
export const send = (message: ClientMessage) => api.postMessage(message)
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
  return <Icon name={open ? 'chevron-down' : 'chevron-right'}/>
}
