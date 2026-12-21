import { render } from 'preact'
import type { HostMessage } from '../src/chat/protocol'
import { api, localize, send, t } from './chat/common'
import { ChatState } from './chat/state'
import { Header, Tabs } from './chat/header'
import { Timeline } from './chat/timeline'
import { Composer } from './chat/composer'
import '@vscode/codicons/dist/codicon.css'
import './chat.css'

const state = new ChatState()

function App() {
  const { tabs, active, settings } = state
  const current = tabs.find(tab => tab.id === active)
  const session = state.sessions.get(active)
  if (!current || !session) return null
  return <>
    <Tabs tabs={tabs} active={active}/>
    <Header key={'header-' + active} current={current} session={session}/>
    <Timeline key={'list-' + active} current={current} items={session.items} announcement={session.announcement}/>
    <Composer key={'input-' + active} current={current} session={session} {...settings} redraw={draw}/>
  </>
}

function draw() {
  if (t) render(<App/>, document.body)
}

window.addEventListener('message', ({ data }: MessageEvent<HostMessage>) => {
  if (data.type === 'snapshot') localize(data.strings)
  state.receive(data)
  if (data.type === 'snapshot' || data.type === 'patch') {
    api.setState({ tabs: data.tabs.map(tab => tab.id), active: data.active })
  }
  draw()
})
send({ type: 'ready' })
