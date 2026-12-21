import { useLayoutEffect, useRef } from 'preact/hooks'
import { providerNames } from '../../src/core/types'
import type { Tab } from '../../src/chat/protocol'
import { Chevron, duration, Icon, send, t } from './common'
import { Markdown, Text } from './markdown'
import { busy, pageSize, rows, type Item, type Row } from './reader'
import type { Conversation } from './state'
import { disclosure, StepRow, Work } from './work'
import { Agent } from './tray'

type Props = { current: Tab; session: Conversation; redraw: () => void }
const hour = (time: number) => new Date(time).toLocaleTimeString('vi', { hour: '2-digit', minute: '2-digit' })

function User({ item, current, session, redraw }: Props & { item: Item<'user'> }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const sent = session.clocks.times.get(item.id)?.sent
  const edit = () => {
    dialog.current?.close()
    if (session.pending) return
    session.text = item.text
    session.focus = true
    session.remind = !!item.attachments.length
    session.error = ''
    redraw()
  }
  return <>
    <div class="bubble">
      <div class="plain"><Text tab={current.id} text={item.text}/></div>
      {item.attachments.map(a => <small class="chip"><Icon name={a.type === 'file' ? 'file' : 'file-media'}/>{a.name}</small>)}
    </div>
    {item.text && <div class="userActions">
      <button title={t.copyUser} aria-label={t.copyUser} disabled={item.text.length > 100000}
        onClick={() => send({ type: 'copy', tab: current.id, text: item.text })}><Icon name="copy"/></button>
      <button title={t.edit} aria-label={t.edit} disabled={!!session.pending || item.text.length > 100000}
        onClick={() => session.text ? dialog.current?.showModal() : edit()}><Icon name="edit"/></button>
      {sent && <small>· {hour(sent)}</small>}
      <dialog ref={dialog} aria-label={t.confirm}>
        <strong>{t.confirm}</strong>
        <div class="toolbar"><button onClick={() => dialog.current?.close()}>{t.keep}</button>
          <button class="primary" onClick={edit}>{t.replace}</button></div>
      </dialog>
    </div>}
  </>
}

function Message({ row, start, end, ...props }: Props & { row: Row; start: number; end: number }) {
  const { item, running, steps, active } = row
  const tab = props.current.id
  if (steps) return <Work {...props} {...{ tab, running, steps, active, start, end }}/>
  switch (item.kind) {
    case 'user': return <User {...props} item={item}/>
    case 'assistant': return <Markdown tab={tab} text={item.markdown}/>
    case 'thinking': case 'tool': return <StepRow {...props} {...{ item, tab, running }}/>
    case 'plan': {
      const done = item.entries.filter(e => e.status === 'completed').length
      const toggle = disclosure(props, 'plan-' + item.id, done < item.entries.length)
      return <>
        <button class="step" {...toggle}><Icon name="checklist"/>{t.plan} · {done}/{item.entries.length}
          <Chevron open={toggle['aria-expanded']}/></button>
        <ul id={toggle['aria-controls']} hidden={!toggle['aria-expanded']}>{item.entries.map(e => <li class={e.status}>
          <span role="img" aria-label={t.tool[e.status] + (e.priority === 'high' ? ' · ' + t.high : '')}>
            <Icon name={e.status === 'completed' ? 'pass-filled' : e.status === 'in_progress' ? 'circle-filled' : 'circle-outline'}/>
          </span><div><Text tab={tab} text={e.content}/></div>
        </li>)}</ul>
      </>
    }
    case 'permission': {
      const selected = item.options[Number(item.resolved)]
      return <small><Icon name="shield"/> {item.title} · {selected ? t[selected.kind] : t.cancelled}</small>
    }
    case 'auth': return <><div>{t.signedOut}</div>
      <button class="primary" onClick={() => send({ type: 'login', tab })}>{t.login}</button></>
    case 'error': return <div role="alert"><strong><Icon name="error"/> {t.failure}</strong>
      <div class="plain">{item.message}</div>
      <button class="link" onClick={() => send({ type: 'new' })}>{t.change}</button></div>
    case 'notice': return <div class="plain"><Icon name="info"/> {item.text}</div>
    case 'subagent': return <Agent item={item}/>
  }
}

function Reply({ reply: { user, text }, session, current }: Props & { reply: NonNullable<Row['reply']> }) {
  const finished = user && session.clocks.times.get(user.id)?.finished
  const time = user && duration(session.clocks.elapsed([user]))
  const disabled = text.length > 100000
  return <div class="reply">
    <button title={disabled ? t.copyLimit : t.reply} aria-label={t.reply} disabled={disabled}
      onClick={() => send({ type: 'copy', tab: current.id, text })}><Icon name="copy"/>{t.reply}</button>
    {time && ' · ' + time}{finished && ' · ' + hour(finished)}
  </div>
}

export function Timeline(props: Props) {
  const { current, session, redraw } = props
  const { anchor, items, announcement } = session
  const list = useRef<HTMLElement>(null)
  const start = Math.max(0, (anchor ?? items.length) - pageSize)
  const end = items.length - start <= pageSize ? items.length : anchor ?? items.length
  const jump = (index?: number) => {
    session.anchor = index
    session.scroll = 0
    session.target = 'messages'
    redraw()
  }
  useLayoutEffect(() => {
    const node = list.current!
    const resize = new ResizeObserver(() => {
      if (session.anchor === undefined) node.scrollTop = node.scrollHeight
    })
    resize.observe(node)
    node.scrollTop = session.scroll
    return () => resize.disconnect()
  }, [])
  useLayoutEffect(() => {
    const node = list.current!
    if (session.target) {
      const target = document.getElementById(session.target)
      session.target = undefined
      target?.focus({ preventScroll: true })
      if (target === node) node.scrollTop = session.scroll
      else if (target) {
        target.scrollIntoView({ block: 'nearest' })
        session.scroll = node.scrollTop
        if (node.scrollHeight - node.scrollTop - node.clientHeight >= 24) session.anchor ??= items.length
      }
    }
    if (session.anchor === undefined) node.scrollTop = node.scrollHeight
  })
  const provider = current.header.provider
  return <>
    <main id="messages" aria-label={t.messages} tabIndex={0} ref={list} onScroll={e => {
      const node = e.currentTarget
      session.scroll = node.scrollTop
      if (node.scrollHeight - node.clientHeight - node.scrollTop < 24) {
        if (end === items.length && session.anchor !== undefined) { session.anchor = undefined; redraw() }
      } else session.anchor ??= items.length
    }}>
      {!items.length && <div class="empty">
        <i class={'brand ' + provider} aria-hidden="true"/><strong>{providerNames[provider]}</strong>
        <div>{t.account} · {current.header.account}</div>
        {current.status === 'starting' ? <p>{t.status.starting}…</p> : <div class="tips">
          <div>{t.hintFile}</div><div>{t.hintSelection}</div>{!!current.header.commands?.length && <div>{t.hintSlash}</div>}
        </div>}
      </div>}
      {start > 0 && <button class="page" onClick={() => jump(start)}>{t.earlier} · {start}</button>}
      {rows(items, start, end, busy(current.status)).map(row => <article key={row.item.id} id={'item-' + row.item.id}
        class={row.steps ? 'group' : row.item.kind} tabIndex={row.item.kind === 'subagent' ? -1 : undefined}
        aria-label={row.item.kind === 'assistant' ? t.agent : row.item.kind === 'user' ? t.user : undefined}>
        <Message {...props} {...{ row, start, end }}/>
        {row.reply && <Reply {...props} reply={row.reply}/>}
      </article>)}
      {end < items.length && <button class="page" onClick={() => jump(end + pageSize >= items.length ? undefined : end + pageSize)}>
        {t.later} · {items.length - end}</button>}
    </main>
    {anchor !== undefined && items.length > anchor && <div class="jump">
      <button class="primary" onClick={() => jump()}><Icon name="arrow-down"/>{t.latest}</button></div>}
    <div class="sr" aria-live="polite" aria-atomic="true">
      {announcement?.kind === 'assistant' && <span key={announcement.id}>{announcement.markdown}</span>}
    </div>
  </>
}
