import type { ClientMessage, Strings } from '../../src/chat/protocol'

declare function acquireVsCodeApi(): {
  postMessage(message: ClientMessage): void
  setState(state: { tabs: string[]; active: string }): void
}
export const api = acquireVsCodeApi()
export const send = (message: ClientMessage) => api.postMessage(message)
export let t: Strings
export function localize(strings: Strings) { t = strings }

export function Icon({ name }: { name: string }) {
  return <i aria-hidden="true" class={'codicon codicon-' + name}/>
}
