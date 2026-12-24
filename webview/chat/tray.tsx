import { source } from './state'
import { agentStatus, openAgent, StopTask, taskTime } from './agents'
import { providerNames } from '../../src/core/types'
import type { Tab } from '../../src/chat/protocol'
import { clock, duration, format, Icon, send, t, useClock } from './common'
import { Glyph } from './glyph'
import { Question } from './question'
import { Permission } from './permission'
import { lastItem, openRequests, type Item } from './reader'
import type { Conversation } from './state'

function Agent({ item }: { item: Item<'subagent'> }) {
  return <span class="agent"><span class="toolbar"><Icon name="organization"/>{t.managed} · {item.name}
    <small class={item.state}>{agentStatus(item)}</small></span><span>{item.task}</span></span>
}

/** One line about the usage limit of this account: nearly reached, reached, or waiting for its reset. */
function Limit({ session, current: { id: tab, near, limitEnds, continueAt }, redraw }: { session: Conversation; current: Tab; redraw: () => void }) {
  const change = <button class="switch-account" onClick={() => { session.panel = 'accounts'; redraw() }}>{t.change}</button>
  if (continueAt) return <div class="limit" role="status"><Glyph name="clock"/><span title={t.keepOpen}>{format(t.continuesAt, clock(continueAt))}</span>
    <button class="cancel-continue" onClick={() => send({ type: 'continue', tab, on: false })}>{t.cancelContinue}</button></div>
  if (limitEnds) return <div class="limit" role="status"><Glyph name="clock"/><span>{format(t.limitEnds, clock(limitEnds))}</span>
    <button class="continue" title={t.keepOpen} onClick={() => send({ type: 'continue', tab, on: true })}>{t.continueThen}</button>{change}</div>
  if (!near) return null
  const key = [near.minutes, near.resetsAt].join()
  if (session.dismissed === key) return null
  const name = near.minutes === 300 ? t.hourLimit : near.minutes === 10080 ? t.weekLimit : t.usageLimit
  return <div class="limit" role="status"><Icon name="warning"/><span>{format(t.nearLimit, name, near.used)}
    {near.resetsAt && ' · ' + format(t.resets, clock(near.resetsAt))}</span>{change}
    <button class="dismiss" title={t.dismiss} aria-label={t.dismiss} onClick={() => { session.dismissed = key; redraw() }}><Icon name="close"/></button></div>
}

export function Tray({ session, current, redraw, compact }: {
  session: Conversation; current: Tab; redraw: () => void; compact: boolean
}) {
  const { items } = session
  const map = (id?: string) => openAgent({ session, redraw }, id)
  const agents = items.filter((i): i is Item<'subagent'> => i.kind === 'subagent')
  const active = agents.find(i => i.state === 'failed' || i.state === 'requires_action') ??
    agents.find(i => i.state === 'running' || i.state === 'pending')
  const plan = lastItem(items, i => i.kind === 'plan' || i.kind === 'user')
  const task = plan?.kind === 'plan' && plan.entries.find(e => e.status === 'in_progress')?.content
  const running = current.status === 'running'
  const background = current.status === 'failed' ? [] : current.header.background ?? []
  useClock(running || !!background.length)
  const time = running && duration(session.clocks.turn())
  const name = providerNames[current.header.provider]
  const silent = running && (current.header.reconnecting ? format(t.reconnecting, name) : session.clocks.silent(items) && format(t.noResponse, name))
  // Codex notices a dead connection only after five minutes. The other CLIs have not shown this problem.
  const stalled = running && current.header.provider === 'codex' && !current.header.background?.length && session.clocks.stalled(items)
  return <>
    <div role="status" aria-label={silent || t.status[current.status]} class={running || current.status === 'stopping' ? 'activity' : 'sr'}>
      <Icon name="loading"/>{time && <span class="time" aria-hidden="true">{time} · </span>}<span>{silent || running && task || t.status[current.status]}</span>
    </div>
    {stalled && <div class="limit stalled" role="status"><Icon name="warning"/><span>{format(t.stalled, name)}</span>
      <button class="nudge" title={t.nudgeHelp} onClick={() => send({ type: 'nudge', tab: current.id })}>{t.nudge}</button></div>}
    {!!background.length && <section class="dock-list background" aria-label={t.background}>
      <div class="dock-title"><b>{t.background}</b><small>{background.length}</small></div>
      <ul>{background.map(task => <li key={task.id}>
        <button class="background-task" title={t.openMap + ' · ' + task.name} onClick={() => map(task.id)}><i class="dot running"/>
          <span>{task.name}</span><small>{taskTime(task)}</small></button>
        <StopTask {...{ current, session, redraw }} id={task.id} name={task.name}/></li>)}</ul>
    </section>}
    <Limit {...{ session, current, redraw }}/>
    {!!current.queue?.length && <section class="dock-list queue" aria-label={t.queued}>
      <div class="dock-title"><Glyph name="clock"/><b>{t.queued}</b><small>{current.queue.length}</small></div>
      <ol>{current.queue.map(({ id, text }) => <li key={id}><span title={text}>{text}</span>
        {current.header.steer && running && <button class="queue-now" title={t.sendNow} aria-label={t.sendNow + ' · ' + text}
          onClick={() => send({ type: 'unqueue', tab: current.id, id, now: true })}><Icon name="arrow-up"/></button>}
        <button class="queue-edit" title={t.unqueue} aria-label={t.unqueue + ' · ' + text} onClick={() => send({ type: 'unqueue', tab: current.id, id, now: false })}><Icon name="edit"/></button></li>)}</ol>
    </section>}
    {!compact && active && <div class="tray"><button class="expanded" title={t.openMap} onClick={() => map()}><Agent item={active}/></button></div>}
  </>
}

/** The oldest request that waits for the user. */
export function Request({ session, current }: { session: Conversation; current: Tab }) {
  const { items } = session
  const open = openRequests(items)
  const item = open.at(0)
  const permission = item?.kind === 'permission' ? item : undefined
  const tab = permission && source(permission, current.id).tab
  const tool = permission?.tool && items.find((i): i is Item<'tool'> => i.kind === 'tool' && source(i, current.id).id === permission.tool && source(i, current.id).tab === tab)
  return <>
    <Permission item={permission} tool={tool || undefined} {...{ current, session }} waiting={open.length - 1}/>
    {item?.kind === 'question' && <Question key={item.id} {...{ item, current, session }} waiting={open.length - 1}/>}
  </>
}
