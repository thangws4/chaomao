import { useRef } from 'preact/hooks'
import { Worker } from './chat/routing'
import { reportFocus } from './focus'
import { render } from 'preact'
import type { HostMessage } from '../src/chat/protocol'
import { localize, rememberPlace, send, t } from './chat/common'
import { ChatState } from './chat/state'
import { Header, Tabs } from './chat/header'
import { Timeline } from './chat/timeline'
import { Composer } from './chat/composer'
import '@vscode/codicons/dist/codicon.css'
import './chat.css'
import './action-menu.css'

const state = new ChatState()
const sync = () => state.sync(send)

function App() {
  const history = useRef<() => void>(null)
  const { tabs, active, enterToSend } = state
  const parent = tabs.find(tab => tab.id === active)
  const current = parent && { ...parent, id: parent.route ?? parent.id }
  const session = state.sessions.get(active)
  if (!current || !session) return <button class="empty" onClick={() => send({ type: 'new' })}>{t.newTab}</button>
  const job = current.jobs?.find(j => j.id === session.branch)
  const branch = job && state.sessions.get(job.id)
  if (job && branch) return <>
    <header>
      <button class="back" title={t.back} aria-label={t.back} onClick={() => { send({ type: 'back', tab: job.id }); session.branch = undefined; draw() }}>← {job.title}</button>
    </header>
    <Timeline key={job.id} current={job.branch} session={branch} redraw={draw}/>
    <Worker job={job} session={session} branch={branch} redraw={draw}/>
  </>
  return <>
    <header>
      <Tabs tabs={tabs} active={active}/>
      <Header key={'header-' + current.id} historyRef={history} where={state.where} current={current} session={session} redraw={draw}/>
    </header>
    <Timeline key={'list-' + active} current={current} session={session} redraw={draw}/>
    <Composer key={'input-' + current.id} current={current} session={session}
      enterToSend={enterToSend} sync={sync} redraw={draw} history={() => history.current?.()}/>
  </>
}

function draw() {
  sync()
  if (t) render(<App/>, document.body)
}

window.addEventListener('message', ({ data }: MessageEvent<HostMessage>) => {
  if (!data || data.type === 'image' || data.type === 'paths' || data.type === 'diagram:asset' || data.type === 'plan') return
  if (data.type === 'snapshot') localize(data.strings)
  if (data.type === 'settings' && data.where !== 'side') rememberPlace(data.where)
  state.receive(data)
  if (data.type === 'reveal' && !state.tabs.some(tab => tab.route === data.part)) {
    // The host loads an earlier part only when someone opens it.
    const job = state.tabs.find(tab => tab.id === data.tab)?.jobs?.some(job => job.id === data.part)
    send({ type: job ? 'openJob' : 'openSegment', tab: data.part })
  }
  draw()
})
send({ type: 'ready' })
reportFocus(send)
