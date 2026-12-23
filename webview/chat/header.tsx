import { useLayoutEffect, useRef, useImperativeHandle, useState } from 'preact/hooks'
import type { Ref } from 'preact'
import type { Place } from '../../src/chat/ui/protocol'
import type { Tab } from '../../src/chat/protocol'
import { providerNames } from '../../src/core/types'
import { liveAgent } from './agents'
import { Icon, send, t } from './common'
import { Menu } from '../menu'
import { Bookmarks, bookmarked } from './bookmarks'
import { Glyph } from './glyph'
import { History } from './history'
import { Plugins } from './plugins'
import { Routing } from './routing'
import type { Item } from './reader'
import { Files } from './work'
import type { Conversation } from './state'

export function Tabs({ tabs, active }: { tabs: Tab[]; active: string }) {
  const bar = useRef<HTMLElement>(null)
  const [crowded, setCrowded] = useState(false)
  const [open, setOpen] = useState(false)
  useLayoutEffect(() => {
    const node = bar.current!
    const reveal = () => {
      node.querySelector('.active')?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
      const more = node.scrollWidth > node.clientWidth
      setCrowded(more)
      if (!more) setOpen(false)
    }
    const observer = new ResizeObserver(reveal)
    observer.observe(node)
    reveal()
    return () => observer.disconnect()
  }, [active, tabs.length])
  const list = tabs.map(({ id, label, title, status, header }, index) => {
    const name = title || t.conversation + ' ' + (index + 1)
    const background = status === 'idle' && !!header.background?.length
    const state = background ? t.background : t.status[status]
    return { id, label, name, full: name + ' · ' + label + ' · ' + state,
      brand: <i class={'brand ' + header.provider} aria-hidden="true"/>, dot: <i class={'dot ' + (background ? 'running' : status)} role="img" aria-label={state}/> }
  })
  return <div class="tabs"><nav aria-label={t.tabs} ref={bar} onWheel={e => { if (!e.deltaX && !e.shiftKey) e.currentTarget.scrollLeft += e.deltaY }}>
    {list.map(({ id, label, name, full, brand, dot }, index) => <span key={id} class={id === active ? 'active' : ''}>
      <button aria-pressed={id === active} aria-label={full} title={full}
        onClick={() => send({ type: 'select', tab: id })} onKeyDown={e => {
          if (e.key === 'Delete') return send({ type: 'close', tab: id })
          const next = e.key === 'ArrowLeft' ? index - 1 : e.key === 'ArrowRight' ? index + 1 :
            e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : undefined
          if (next === undefined) return
          e.preventDefault()
          const position = (next + tabs.length) % tabs.length
          bar.current?.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')[position]?.focus()
          send({ type: 'select', tab: tabs[position].id })
        }}>{brand}{dot}<b>{name}</b></button>
      <button aria-label={t.close + ' · ' + label} title={t.close} onClick={() => send({ type: 'close', tab: id })}>
        <Icon name="close"/></button>
    </span>)}
  </nav>
    <button class="new-tab icon-tip" aria-label={t.newTab} onClick={() => send({ type: 'new' })}><Icon name="add"/></button>
    {crowded && <div class="menu-anchor">
      <button class="all-tabs icon-tip" aria-label={t.allTabs} aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="chevron-down"/></button>
      {open && <Menu class="tab-list" label={t.allTabs} close={() => setOpen(false)}>
        {list.map(({ id, name, full, brand, dot }) => <button key={id} class={id === active ? 'active' : ''} aria-current={id === active} aria-label={full} title={full}
          onClick={() => send({ type: 'select', tab: id })}>{brand}<b>{name}</b>{dot}</button>)}
      </Menu>}
    </div>}
  </div>
}

export function Header({ current, session, redraw, historyRef, where }: {
  current: Tab; session: Conversation; redraw: () => void; historyRef: Ref<() => void>; where: Place
}) {
  const { id: tab, header: h, jobs = [], proposals = [], issue } = current
  const count = jobs.length + proposals.length + (h.background?.length ?? 0) +
    session.items.filter(i => i.kind === 'subagent' && liveAgent(i)).length
  const waiting = jobs.some(job => job.status === 'permission')
  const edits = session.items.filter((i): i is Item<'tool'> => i.kind === 'tool' && !!i.diffs?.length && i.status !== 'failed')
  // A list of steps starts after the last item that is not a step.
  const group = (id: string) => {
    let start = Number(id)
    while (start && ['tool', 'thinking'].includes(session.items[start - 1].kind)) start--
    return 'group-' + start
  }
  const marks = bookmarked(session).length
  const dialog = useRef<HTMLDialogElement>(null)
  const idle = current.status === 'idle'
  useLayoutEffect(() => { if (!idle) dialog.current?.close() }, [idle])
  const panel = (name?: Conversation['panel']) => {
    session.panel = name
    session.truncated = false
    session.preview = session.handoff
    redraw()
  }
  const history = () => {
    session.entries = undefined
    panel()
    dialog.current?.showModal()
    // VS Code runs the webview in a cross-origin frame, where autofocus is blocked.
    dialog.current?.querySelector('input')?.focus()
    send({ type: 'history', tab })
  }
  useImperativeHandle(historyRef, () => history, [tab])
  return <>
    <div class="toolbar routes">
      <button class="account" title={t.primary + ' · ' + current.label} aria-label={t.primary + ' · ' + current.label}
        aria-haspopup="dialog" onClick={() => panel('accounts')}><i class={'brand ' + h.provider} aria-hidden="true"/>
        <span>{current.archived ? t.selectAccount : h.account}</span>
        {issue && !current.archived && <small class="failed">{t[issue]}</small>}<Icon name="chevron-down"/></button>
      {!!edits.length && <span class="session-changes" title={t.changedFiles}><Files {...{ session, redraw, group }} id="session" steps={edits}/></span>}
      <button class={'workers' + (waiting || proposals.length ? ' attention' : '')} aria-label={t.subagent + ' (' + count + ')'}
        title={waiting ? t.permission : t.subagent} aria-haspopup="dialog" onClick={() => panel('tasks')}>
        <Icon name="organization"/>{!!count && <><span>{t.subagent}</span><b class="worker-count">{count}</b></>}</button>
      <button class={'bookmarks' + (marks ? '' : ' unused')} aria-label={t.bookmarks + ' (' + marks + ')'} title={t.bookmarks} aria-haspopup="dialog" onClick={() => panel('bookmarks')}>
        <Glyph name="bookmark"/>{!!marks && <b class="worker-count">{marks}</b>}</button>
      <div class="menu-anchor">
        <button class="more icon-tip" aria-label={t.menu} aria-expanded={session.panel === 'menu'}
          onClick={() => panel(session.panel === 'menu' ? undefined : 'menu')}><Icon name="ellipsis"/></button>
        {session.panel === 'menu' && <Menu class="menu" label={t.menu} close={() => { if (session.panel === 'menu') panel() }}>
          <button onClick={() => send({ type: 'new' })}><Icon name="add"/>{t.newTab}</button>
          <button class="history" disabled={!idle} onClick={history}><Icon name="history"/>{t.history}</button>
          <button disabled={!current.canResume} title={!current.canResume ? t.noResume : undefined}
            aria-label={t.resume} onClick={() => send({ type: 'resume', tab })}><Icon name="terminal"/>{t.resume}</button>
          {h.provider === 'claude' && <button class="cloud" onClick={() => send({ type: 'cloud', tab })}><Icon name="cloud"/>{t.cloud}</button>}
          <button class="manage-plugins" disabled={current.archived || current.switching} onClick={() => panel('plugins')}><Icon name="extensions"/>{t.plugins.menu}</button>
          <button class="show-bookmarks" onClick={() => panel('bookmarks')}><Icon name="bookmark"/>{t.bookmarks}</button>
          {where === 'side' && <button class="expand" onClick={() => send({ type: 'expand', tab })}><Icon name="screen-full"/>{t.expand}</button>}
          {where !== 'editor' && <button onClick={() => send({ type: 'place', tab, where: 'editor' })}><Icon name="editor-layout"/>{t.openInEditor}</button>}
          {where !== 'window' && <button onClick={() => send({ type: 'place', tab, where: 'window' })}><Icon name="multiple-windows"/>{t.openInWindow}</button>}
          {where !== 'side' && <button onClick={() => send({ type: 'place', tab, where: 'side' })}><Icon name="layout-sidebar-right"/>{t.openInSideBar}</button>}
          <button disabled={!idle} onClick={() => panel('handoff')}><Icon name="note"/>{t.transfer}</button>
          {h.version && <><hr/><small class="cli-version">{[providerNames[h.provider] + ' CLI ' + h.version, h.models?.find(m => m.id === h.model)?.name ?? h.model,
            h.effort?.choices.find(c => c.id === h.effort!.current)?.name].filter(Boolean).join(' · ')}</small></>}
        </Menu>}
      </div>
    </div>
    {session.panel === 'plugins' ? <Plugins {...{ current, session, redraw }}/> : session.panel === 'bookmarks' ? <Bookmarks {...{ current, session, redraw }}/> :
      session.panel && session.panel !== 'menu' && <Routing key={session.panel} {...{ current, session, redraw }}/>}
    {current.archived && <small>{t.archived}</small>}
    {current.warning && <small role="alert">{current.warning}</small>}
    {idle && !session.handoff && (current.segments?.length ?? 0) > 1 &&
      <button class="transfer" onClick={() => panel('handoff')}><Icon name="note"/>{t.transfer}</button>}
    <History tab={tab} dialog={dialog} entries={session.entries} load={id => {
      dialog.current?.close()
      send({ type: 'load', tab, id })
    }}/>
  </>
}
