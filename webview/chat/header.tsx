import { useLayoutEffect, useRef, useImperativeHandle } from 'preact/hooks'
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

/** The name of the conversation. It opens a list of all open ones. */
function Tabs({ tabs, active }: { tabs: Tab[]; active: string }) {
  const nav = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    // A click outside the webview does not reach the popover.
    const hide = () => nav.current?.hidePopover()
    window.addEventListener('blur', hide)
    return () => window.removeEventListener('blur', hide)
  }, [])
  const list = tabs.map(({ id, label, title, status, header }, index) => {
    const name = title || t.conversation + ' ' + (index + 1)
    const state = status === 'idle' && header.background?.length ? 'running' : status
    return { id, label, name, state, provider: header.provider, text: status !== state ? t.background : t.status[status] }
  })
  const others = list.filter(({ id }) => id !== active)
  const notice = others.find(({ state }) => state === 'permission') ?? others.find(({ state }) => state === 'running')
  const current = list.find(({ id }) => id === active)
  return <>
    <button class="title" popovertarget="sessions" aria-haspopup="true" aria-label={current?.name + ' · ' + t.allTabs + ' (' + tabs.length + ')'}
      title={current?.name + ' · ' + current?.label}><b>{current?.name}</b>
      {notice && <i class={'dot ' + notice.state} role="img" aria-label={notice.name + ' · ' + notice.text}/>}
      {!!others.length && <Icon name="chevron-down"/>}</button>
    <nav id="sessions" popover="auto" aria-label={t.tabs} ref={nav} onToggle={e => {
      if (e.newState === 'open') e.currentTarget.querySelector<HTMLElement>('.active button')?.focus()
    }} onKeyDown={e => {
      const rows = [...e.currentTarget.querySelectorAll<HTMLElement>('button[aria-pressed]')]
      const at = rows.indexOf((e.target as Element).closest('span')?.querySelector('button') as HTMLElement)
      const next = e.key === 'ArrowUp' ? at - 1 : e.key === 'ArrowDown' ? at + 1 : e.key === 'Home' ? 0 : e.key === 'End' ? rows.length - 1 : undefined
      if (e.key === 'Delete' && list[at]) send({ type: 'close', tab: list[at].id })
      if (next === undefined) return
      e.preventDefault()
      rows[(next + rows.length) % rows.length]?.focus()
    }}>
      {list.map(({ id, label, name, state, text, provider }) => <span key={id} class={id === active ? 'active' : ''}>
        <button aria-pressed={id === active} aria-label={name + ' · ' + label + ' · ' + text} title={name + ' · ' + label + ' · ' + text}
          onClick={() => { nav.current?.hidePopover(); send({ type: 'select', tab: id }) }}>
          <i class={'brand ' + provider} aria-hidden="true"/><b>{name}</b><i class={'dot ' + state} role="img" aria-label={text}/></button>
        <button aria-label={t.close + ' · ' + label} title={t.close} onClick={() => send({ type: 'close', tab: id })}><Icon name="close"/></button>
      </span>)}
    </nav>
  </>
}

export function Header({ tabs, active, current, session, redraw, historyRef, where }: {
  tabs: Tab[]; active: string; current: Tab; session: Conversation; redraw: () => void; historyRef: Ref<() => void>; where: Place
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
        {current.archived ? <span>{t.selectAccount}</span> : issue && <small class="failed">{t[issue]}</small>}</button>
      <Tabs tabs={tabs} active={active}/>
      {!!edits.length && <span class="session-changes" title={t.changedFiles}><Files {...{ session, redraw, group }} id="session" steps={edits}/></span>}
      {!!count && <button class={'workers' + (waiting || proposals.length ? ' attention' : '')} aria-label={t.subagent + ' (' + count + ')'}
        title={waiting ? t.permission : t.subagent} aria-haspopup="dialog" onClick={() => panel('tasks')}>
        <Icon name="organization"/><b class="worker-count">{count}</b></button>}
      <button class={'bookmarks' + (marks ? '' : ' unused')} aria-label={t.bookmarks + ' (' + marks + ')'} title={t.bookmarks} aria-haspopup="dialog" onClick={() => panel('bookmarks')}>
        <Glyph name="bookmark"/>{!!marks && <b class="worker-count">{marks}</b>}</button>
      <button class="history icon-tip" aria-label={t.history} aria-haspopup="dialog" disabled={!idle} onClick={history}><Icon name="history"/></button>
      <button class="new-tab icon-tip" aria-label={t.newTab} onClick={() => send({ type: 'new' })}><Glyph name="chat"/></button>
      <div class="menu-anchor">
        <button class="more icon-tip" aria-label={t.menu} aria-expanded={session.panel === 'menu'}
          onClick={() => panel(session.panel === 'menu' ? undefined : 'menu')}><Icon name="ellipsis"/></button>
        {session.panel === 'menu' && <Menu class="menu" label={t.menu} close={() => { if (session.panel === 'menu') panel() }}>
          <button class="change-account" onClick={() => panel('accounts')}><Icon name="account"/>{t.change}</button>
          <button class="show-workers" onClick={() => panel('tasks')}><Icon name="organization"/>{t.subagent}</button>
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
