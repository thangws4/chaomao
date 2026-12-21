import { render } from 'preact'
import type { HostMessage } from '../src/chat/protocol'
import { localize, send, t } from './chat/common'
import { useEffect } from 'preact/hooks'
import { busy } from './chat/reader'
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
  const ticking = current && busy(current.status)
  useEffect(() => {
    if (!ticking) return
    const timer = setInterval(draw, 1000)
    return () => clearInterval(timer)
  }, [ticking])
  if (!current || !session) return <button class="empty" onClick={() => send({ type: 'new' })}>{t.newTab}</button>
  return <>
    <Tabs tabs={tabs} active={active}/>
    <Header key={'header-' + active} current={current} session={session}/>
    <Timeline key={'list-' + active} current={current} session={session} redraw={draw}/>
    <Composer key={'input-' + active} current={current} session={session} {...settings} redraw={draw}/>
  </>
}

function draw() {
  if (t) render(<App/>, document.body)
}

window.addEventListener('message', ({ data }: MessageEvent<HostMessage>) => {
  if (data.type === 'snapshot') localize(data.strings)
  state.receive(data)
  draw()
})
send({ type: 'ready' })
