import { useLayoutEffect, useRef } from 'preact/hooks'
import type { Tab } from '../../src/chat/protocol'
import { duration, format, Icon, send, t, useClock } from './common'
import { lastItem, pageSize, type Item } from './reader'
import type { Conversation } from './state'

export function agentStatus(item: Item<'subagent'>) {
  return {
    pending: t.tool.pending, completed: t.tool.completed, failed: t.tool.failed, running: t.tool.in_progress,
    cancelled: t.cancelled, disconnected: t.disconnected, idle: t.idle, requires_action: t.requiresAction, unknown: t.unknown
  }[item.state]
}

function Agent({ item, count }: { item: Item<'subagent'>; count?: number }) {
  return <span class="agent"><span class="toolbar"><Icon name="organization"/>{t.subagent}{count && ' (' + count + ')'} · {item.name}
    <small class={item.state}>{agentStatus(item)}</small></span><span>{item.task}</span></span>
}

export function Tray({ session, current, redraw, compact }: {
  session: Conversation; current: Tab; redraw: () => void; compact: boolean
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const { items } = session
  const agents = items.filter((i): i is Item<'subagent'> => i.kind === 'subagent')
  const active = agents.find(i => i.state === 'failed' || i.state === 'requires_action') ??
    agents.find(i => i.state === 'running' || i.state === 'pending')
  const user = lastItem(items, i => i.kind === 'user')
  const plan = lastItem(items, i => i.kind === 'plan' || i.kind === 'user')
  const task = plan?.kind === 'plan' && plan.entries.find(e => e.status === 'in_progress')?.content
  useClock(current.status === 'running' && !!user)
  const time = user && duration(session.clocks.elapsed([user]))
  useLayoutEffect(() => { if (compact) dialog.current?.close() }, [compact])
  return <>
    <div role="status" aria-label={t.status[current.status]} class={current.status === 'running' || current.status === 'stopping' ? 'activity' : 'sr'}>
      <Icon name="loading"/>{current.status === 'running' && time && <span aria-hidden="true">{time} · </span>}<span>{current.status === 'running' && task || t.status[current.status]}</span>
    </div>
    {current.queued && <small>{t.queued}</small>}
    {!!agents.length && <div class="tray">
      <button class={!compact && active ? 'expanded' : ''} onClick={() => dialog.current?.showModal()}>
        {!compact && active ? <Agent item={active} count={agents.length}/> :
          <><i class={'dot ' + (active?.state ?? 'idle')}/>{t.subagent} ({agents.length})</>}
      </button>
      <dialog aria-label={t.subagent} ref={dialog}>
        <div class="toolbar"><strong>{t.subagent}</strong>
          <button aria-label={t.dismiss} title={t.dismiss} onClick={() => dialog.current?.close()}><Icon name="close"/></button></div>
        {agents.map(item => <div key={item.id}><Agent item={item}/>
          <button onClick={() => {
            dialog.current?.close()
            session.anchor = Math.min(items.length, Number(item.id) + pageSize)
            session.target = 'item-' + item.id
            redraw()
          }}>{t.task}</button></div>)}
      </dialog>
    </div>}
  </>
}

export function Permission({ item, current, waiting }: { item?: Item<'permission'>; current: Tab; waiting: number }) {
  const card = useRef<HTMLDivElement>(null)
  const inside = useRef(false)
  useLayoutEffect(() => {
    if (item) {
      document.querySelectorAll('dialog[open]').forEach(node => (node as HTMLDialogElement).close())
      card.current?.focus({ preventScroll: true })
      card.current?.scrollIntoView({ block: 'nearest' })
    } else if (inside.current && document.activeElement === document.body) document.querySelector('textarea')?.focus()
    if (!item) inside.current = false
  }, [item?.id])
  if (!item) return null
  const choose = (option: number) => {
    if (item.options[option]) send({ type: 'permission', tab: current.id, id: item.id, option })
  }
  return <div class="request permission" ref={card} role="group" tabIndex={-1} aria-label={t.permission + ' · ' + item.title}
    onFocusIn={() => { inside.current = true }}
    onFocusOut={e => { if (e.relatedTarget && !card.current?.contains(e.relatedTarget as Node)) inside.current = false }}
    onKeyDown={e => {
      if (e.repeat || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || e.isComposing || !/^[1-4]$/.test(e.key)) return
      e.preventDefault()
      choose(Number(e.key) - 1)
    }}>
    <div class="toolbar"><Icon name="shield"/><strong>{t.permission}</strong>
      {waiting > 0 && <small class="waiting">{format(t.waiting, waiting)}</small>}</div>
    <div class="question" tabIndex={0}>
      <div class="plain">{item.title}</div>
      {current.readOnly && <small>{t.codexWarning}</small>}
      {item.options.some(o => o.kind === 'allow_always') && <small>{t.lasting}</small>}
    </div>
    <div class={item.options.some(o => item.options.filter(v => v.kind === o.kind).length > 1) ? 'options long' : 'options'}>{item.options.map(({ kind, name }, option) =>
      <button title={name} data-kind={kind} aria-keyshortcuts={option < 4 ? String(option + 1) : undefined}
        onClick={() => choose(option)}>
        {option < 4 && <kbd>{option + 1}</kbd>}
        {t[kind]}{item.options.filter(o => o.kind === kind).length > 1 && ' · ' + name}
      </button>)}</div>
  </div>
}
