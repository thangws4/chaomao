import { reportFocus } from './focus'
import { render } from 'preact'
import { useEffect, useReducer } from 'preact/hooks'
import type { ProviderId } from '../src/core/types'
import type { ClientMessage, HostMessage } from '../src/ui/protocol'
import { App } from './App'
import { reduce } from './state'
import '@vscode/codicons/dist/codicon.css'
import './styles.css'
import './action-menu.css'

declare function acquireVsCodeApi(): {
  postMessage(message: ClientMessage): void
  getState(): ProviderId[] | undefined
  setState(collapsed: ProviderId[]): void
}
const api = acquireVsCodeApi()
const send = (message: ClientMessage) => api.postMessage(message)

function Sidebar() {
  const [model, dispatch] = useReducer(reduce, {
    language: 'en', collapsed: api.getState() ?? [], now: 0, offset: 0
  })
  useEffect(() => {
    const receive = ({ data }: MessageEvent<HostMessage>) => {
      if (data?.type === 'state' || data?.type === 'init') dispatch({ type: 'receive', message: data, at: Date.now() })
    }
    window.addEventListener('message', receive)
    const timer = setInterval(() => dispatch({ type: 'tick', at: Date.now() }), 30000)
    send({ type: 'ready' })
    return () => { clearInterval(timer); window.removeEventListener('message', receive) }
  }, [])
  useEffect(() => api.setState(model.collapsed), [model.collapsed])
  if (!model.strings || !model.state) return null
  return <App {...model} state={model.state} strings={model.strings} send={send}
    toggle={provider => dispatch({ type: 'toggle', provider })}/>
}
const root = document.getElementById('root')!
root.replaceChildren()
render(<Sidebar/>, root)
reportFocus(send)
