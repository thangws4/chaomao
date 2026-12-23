import type { JSX } from 'preact'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { providerNames } from '../../src/core/types'
import { queueLimit, type AgentNode, type JobView, type Tab } from '../../src/chat/protocol'
import { duration, format, Icon, send, t, useClock } from './common'
import { Glyph } from './glyph'
import { choiceName, modelName, tokenCount, type Item } from './reader'
import type { Conversation } from './state'

type Props = { current: Tab; session: Conversation; redraw: () => void }
type Shown = AgentNode & { note?: string }

// The tab always knows its jobs. The host adds their progress when it can.
function agentNodes({ current, session }: Pick<Props, 'current' | 'session'>): Shown[] {
  const jobs = current.jobs ?? []
  return [...session.map?.filter(n => !n.job) ?? [], ...jobs.map((job): Shown => ({
    kind: 'agent', provider: job.branch.header.provider, account: job.branch.header.account, name: job.title,
    ...session.map?.find(n => n.id === job.id), id: job.id, job: true, waiting: job.status === 'permission', note: jobStatus(job),
    state: liveJob(job) ? 'running' : job.status === 'completed' ? 'completed' : job.status === 'cancelled' || job.status === 'interrupted' ? 'stopped' : 'failed'
  }))]
}

export function agentStatus(item: Item<'subagent'>) {
  return {
    pending: t.tool.pending, completed: t.tool.completed, failed: t.tool.failed, running: t.tool.in_progress,
    cancelled: t.cancelled, disconnected: t.disconnected, idle: t.idle, requires_action: t.requiresAction, unknown: t.unknown
  }[item.state]
}

export const liveAgent = (item: Item<'subagent'>) => ['pending', 'running', 'requires_action'].includes(item.state)
export const liveJob = (job: JobView) => ['starting', 'running', 'permission', 'stopping'].includes(job.status)
export const jobStatus = ({ status }: JobView) => status in t.status ? t.status[status as Tab['status']] :
  t[status as 'completed' | 'cancelled' | 'quota' | 'interrupted']
export const taskTime = ({ startedAt, endedAt }: { startedAt?: number; endedAt?: number }) =>
  startedAt ? duration(Math.max(0, Math.floor(((endedAt ?? Date.now()) - startedAt) / 1000))) : ''

// The CLI has no direct way to steer its own tasks, so the main agent does it.
function steer({ current, session, redraw }: Props, id: string, change?: string) {
  session.steers.set(id, 'sending')
  send({ type: 'steer', tab: current.id, id, ...(change && { change }) })
  redraw()
}
const canSteer = ({ status, queue = [], archived }: Tab, session: Conversation) =>
  !archived && !session.pending && (status === 'idle' || (status === 'running' && queue.length < queueLimit))

export function StopTask({ id, name, label, ...props }: Props & { id: string; name: string; label?: boolean }) {
  const asked = props.session.steers.get(id)
  return <button class="stop-task" title={t.stop} aria-label={t.stop + ' · ' + name}
    disabled={asked === 'sending' || asked === 'sent' || !canSteer(props.current, props.session)}
    onClick={() => steer(props, id)}><Icon name="debug-stop"/>{label && t.stop}</button>
}

export function openAgent({ session, redraw }: Pick<Props, 'session' | 'redraw'>, id?: string) {
  session.panel = 'tasks'
  session.agent = id
  session.detail = undefined
  redraw()
}

function State({ node }: { node: Pick<AgentNode, 'state' | 'waiting'> }) {
  const label = stateName(node)
  return <span class={'node-state ' + (node.waiting ? 'waiting' : node.state)} title={label}>{node.waiting ? <i class="dot permission"/> :
    <Glyph name={node.state === 'running' ? 'loading' : node.state === 'completed' ? 'check' : node.state === 'failed' ? 'failed' : 'slash'}/>}
  <span class="sr">{label}</span></span>
}
const stateName = ({ state, waiting }: Pick<AgentNode, 'state' | 'waiting'>) => waiting ? t.status.permission :
  state === 'running' ? t.tool.in_progress : state === 'stopped' ? t.stopped : t.tool[state]

const Brand = ({ node }: { node: AgentNode }) => node.provider
  ? <i class={'brand ' + node.provider} aria-hidden="true"/> : <Glyph name="terminal"/>

function Tags({ node }: { node: Pick<AgentNode, 'kind' | 'model' | 'effort' | 'provider'> }) {
  return <span class="node-tags">
    {node.model ? <b title={node.model}>{modelName(node.model)}</b> : <span>{node.kind === 'agent' ? t.modelUnknown : t.commandKind}</span>}
    {node.effort && <span class="node-effort">{effortName(node.effort)}</span>}
  </span>
}
const effortName = (effort: string) => effort[0].toUpperCase() + effort.slice(1)

function Card({ node, open }: { node: Shown; open: () => void }) {
  return <button class={'node-card ' + node.state + (node.job ? ' job' : '')} data-id={node.id} aria-haspopup="dialog" title={node.name}
    onClick={open}>
    <span class="node-head"><Brand node={node}/><span class="node-title">{node.name}</span><State node={node}/></span>
    <Tags node={node}/>
    {node.account && <span class="node-foot"><span><Icon name="account"/>{node.account}</span></span>}
    <span class="node-foot"><code>{node.state === 'running' ? node.activity || node.type || '' : node.note ?? stateName(node)}</code><time>{taskTime(node)}</time></span>
  </button>
}

type Link = { d: string; live: boolean }
// Lines run in the free space at the left of a level, then between its rows.
function links(box: HTMLElement, nodes: AgentNode[]): Link[] {
  const base = box.getBoundingClientRect()
  const rects = new Map([...box.querySelectorAll<HTMLElement>('[data-id]')].map(el => [el.dataset.id, el.getBoundingClientRect()]))
  return nodes.flatMap(node => {
    const from = rects.get(node.parent ?? '') ?? rects.get('')
    const to = rects.get(node.id)
    if (!from || !to) return []
    const x = from.left - base.left + 14, y = from.bottom - base.top
    const left = to.left - base.left, top = to.top - base.top
    const d = left - x < 30
      ? `M${x} ${y}V${top + 18}q0 8 8 8H${left}`
      : `M${x} ${y}V${top - 18}q0 8 8 8H${left + 12}q8 0 8 8V${top}`
    return [{ d, live: node.state === 'running' }]
  }).sort((a, b) => Number(a.live) - Number(b.live))
}

const recent = 6
export function AgentMap(props: Props) {
  const { current, session } = props
  const [all, showAll] = useState(false)
  const [lines, draw] = useState<Link[]>([])
  const box = useRef<HTMLDivElement>(null)
  const { header: h } = current
  useEffect(() => {
    const load = () => send({ type: 'map', tab: current.id })
    load()
    const timer = setInterval(load, 2000)
    return () => clearInterval(timer)
  }, [current.id])
  useClock(true)
  const nodes = agentNodes(props)
  const ids = new Set(nodes.map(n => n.id))
  const parent = (n: AgentNode) => n.parent && ids.has(n.parent) ? n.parent : ''
  const top = nodes.filter(n => !parent(n))
  const done = top.filter(n => n.state !== 'running')
  const older = all ? [] : done.slice(0, -recent)
  const level = (id: string): JSX.Element | null => {
    const items = (id ? nodes.filter(n => parent(n) === id) : top.filter(n => !older.includes(n)))
      .sort((a, b) => Number(b.state === 'running') - Number(a.state === 'running'))
    return items.length ? <ul>{items.map(node => {
      const children = level(node.id)
      return <li key={node.id} class={children ? 'group' : undefined}><Card node={node} open={() => openAgent(props, node.id)}/>{children}</li>
    })}</ul> : null
  }
  const count = (state: AgentNode['state']) => nodes.filter(n => n.state === state).length
  const shown = nodes.map(n => n.id + n.parent + n.state).join() + all
  useLayoutEffect(() => {
    const node = box.current!
    const measure = () => {
      const next = links(node, nodes)
      draw(old => JSON.stringify(old) === JSON.stringify(next) ? old : next)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [shown])
  const summary = [[count('running'), t.tool.in_progress], [count('completed'), t.tool.completed], [count('failed'), t.tool.failed],
    [count('stopped'), t.stopped]].flatMap(([n, label]) => n ? [n + ' ' + label] : [])
  return <div class="agent-map">
    {!!summary.length && <small class="map-summary" role="status">{summary.join(' · ')}</small>}
    <div class="map-graph" ref={box}>
      <svg aria-hidden="true">{lines.map(({ d, live }) => <path key={d} d={d} class={live ? 'running' : ''}/>)}</svg>
      <div class="node-card root" data-id="">
        <span class="node-head"><i class={'brand ' + h.provider} aria-hidden="true"/><span class="node-title">{providerNames[h.provider]}</span>
          <small>{t.status[current.status]}</small></span>
        <Tags node={{ kind: 'agent', model: choiceName(h.models, h.model), effort: choiceName(h.effort?.choices, h.effort?.current) }}/>
        <span class="node-foot"><span><Icon name="account"/>{h.account}</span></span>
      </div>
      {level('')}
    </div>
    {session.map && !nodes.length && <small class="empty">{t.noAgents}</small>}
    {!!older.length && <button class="link" onClick={() => showAll(true)}>{format(t.olderAgents, older.length)}</button>}
  </div>
}

function Progress({ node, session }: { node: AgentNode; session: Conversation }) {
  const list = useRef<HTMLOListElement>(null)
  const follow = useRef(true)
  const detail = session.detail?.id === node.id ? session.detail.detail : undefined
  const steps = detail?.steps ?? []
  useLayoutEffect(() => { if (follow.current && list.current) list.current.scrollTop = list.current.scrollHeight }, [steps.length, steps.at(-1)?.text])
  if (!steps.length) return <pre tabIndex={0}>{detail?.output || (detail ? node.state === 'running' ? t.noOutput : t.noActivity : t.loading)}</pre>
  return <ol tabIndex={0} aria-label={t.progress} ref={list} onScroll={({ currentTarget: el }) => {
    follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24
  }}>{steps.map(({ kind, text, failed }, i) => <li key={i} class={kind + (failed ? ' failed' : '')}>
      {kind !== 'message' && <Glyph name={failed ? 'failed' : kind === 'command' ? 'terminal' : 'wrench'}/>}<span title={text}>{text}</span></li>)}
    {node.state === 'running' && <li class="now"><Glyph name="loading"/><span class="live">{t.working}</span></li>}
  </ol>
}

/** The small window of one agent. It stays open when the agent ends, so the result remains readable. */
export function AgentWindow(props: Props) {
  const { current, session, redraw } = props
  const dialog = useRef<HTMLDialogElement>(null)
  const [change, edit] = useState('')
  const id = session.agent!
  const node = agentNodes(props).find(n => n.id === id)
  const job = current.jobs?.find(j => j.id === id)
  const live = node?.state === 'running'
  const asked = session.steers.get(id)
  useLayoutEffect(() => { dialog.current?.showModal(); dialog.current?.focus() }, [])
  useEffect(() => {
    const load = () => send({ type: 'task', tab: current.id, id })
    load()
    // One more read after the end shows the last steps.
    if (!live) return
    const timer = setInterval(load, 1500)
    return () => clearInterval(timer)
  }, [current.id, id, live])
  useEffect(() => { if (asked === 'sent') edit('') }, [asked])
  const close = () => { session.agent = undefined; redraw() }
  if (!node) return <dialog ref={dialog} class="agent-window" closedby="any" tabIndex={-1} onClose={close} aria-label={t.agentMap}>
    <div class="toolbar"><span>{session.map ? t.agentGone : t.loading}</span>
      <button class="dismiss" title={t.dismiss} aria-label={t.dismiss} onClick={close}><Icon name="close"/></button></div></dialog>
  const detail = session.detail?.id === id ? session.detail.detail : undefined
  const ready = !!change.trim() && asked !== 'sending' && canSteer(current, session)
  const time = taskTime(node)
  return <dialog ref={dialog} class="agent-window" closedby="any" tabIndex={-1} onClose={close} aria-labelledby="agent-title">
    <div class="toolbar"><Brand node={node}/><strong id="agent-title" title={node.name}>{node.name}</strong><State node={node}/>
      <button class="dismiss" title={t.dismiss} aria-label={t.dismiss} onClick={close}><Icon name="close"/></button></div>
    <dl>
      <div class="facts-model"><dt>{t.model}</dt>
        <dd title={node.model}>{node.model ? modelName(node.model) : node.kind === 'agent' ? t.modelUnknown : t.commandKind}</dd>
        {node.effort && <><dt>{t.effort}</dt><dd class="node-effort">{effortName(node.effort)}</dd></>}
        {node.type && <><dt>{t.typeLabel}</dt><dd class="facts-type">{node.type}</dd></>}</div>
      {node.account && <div><dt>{t.accountLabel}</dt>
        <dd><Icon name="account"/>{node.provider && providerNames[node.provider] + ' · '}{node.account}</dd></div>}
      {!!(time || node.tokens) && <div class="facts-usage">
        {time && <><dt>{t.elapsed}</dt><dd>{time}</dd></>}
        {!!node.tokens && <><dt>{t.context}</dt><dd>{format(t.tokenTotal, tokenCount(node.tokens))}</dd></>}</div>}
    </dl>
    <Progress node={node} session={session}/>
    {(detail?.command || detail?.prompt) && <details><summary>{detail.prompt ? t.assignment : t.command}</summary>
      {detail.prompt && <pre tabIndex={0}>{detail.prompt}</pre>}{detail.command && <pre class="command" tabIndex={0}>{detail.command}</pre>}</details>}
    {job ? <div class="toolbar">
      <button class="open-branch" onClick={() => {
        session.branch = job.id
        session.agent = session.panel = undefined
        send({ type: 'openJob', tab: job.id })
        redraw()
      }}><Icon name="comment-discussion"/>{t.openBranch}</button>
      {liveJob(job) && <button class="stop" aria-label={t.stop + ' · ' + job.title} onClick={() => send({ type: 'cancel', tab: job.id })}>
        <Icon name="debug-stop"/>{t.stop}</button>}
    </div> : live && (node.inTurn ? <small>{t.inTurn}</small> : <form onSubmit={e => { e.preventDefault(); if (ready) steer(props, id, change.trim()) }}>
      <input aria-label={t.changeAsk} placeholder={t.changeAsk} maxLength={8000} value={change} onInput={e => edit(e.currentTarget.value)}/>
      <button class="primary" title={t.send} aria-label={t.send} disabled={!ready}><Icon name="newline"/></button>
      <StopTask {...props} id={id} name={node.name}/>
      <small role="status" class={asked === 'failed' ? 'failed' : ''}>{asked === 'failed' ? t.steerFailed : asked === 'sent' ? t.steerSent :
        current.status === 'running' ? t.changeLater : t.changeHelp}</small>
    </form>)}
  </dialog>
}
