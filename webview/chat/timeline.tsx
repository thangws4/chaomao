import { memo } from 'preact/compat'
import { useLayoutEffect, useRef } from 'preact/hooks'
import { mentionedFiles, mentions } from '../../src/chat/mentions'
import { providerNames } from '../../src/core/types'
import type { Tab } from '../../src/chat/protocol'
import { Chevron, duration, format, Icon, send, t, useClock } from './common'
import { Glyph } from './glyph'
import { Link, Markdown, Text } from './markdown'
import { ImagePreview } from './image'
import { activeStep, busy, pageSize, rows, type Item, type Row } from './reader'
import { source, type Conversation } from './state'
import { disclosure, StepRow, Work } from './work'
import { agentStatus } from './agents'

type Props = { current: Tab; session: Conversation; redraw: () => void }
const hour = (time: number) => new Date(time).toLocaleTimeString('en', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

/** What the user wrote, with the files that it names. */
function Sent({ tab, item: { text, attachments } }: { tab: string; item: Item<'user'> }) {
  const marks = mentions(text, attachments.flatMap(a => a.type === 'file' && !a.open && !a.key ? [a.name] : []))
  const names = new Set(marks.map(m => m.name))
  return <>
    <div class="plain">{marks.map(({ start, end, name }, i) => {
      const [, path, line = 1] = /^(.+?)(?::(\d+)(?:-\d+)?)?$/.exec(name)!
      return <><Text tab={tab} text={text.slice(marks[i - 1]?.end ?? 0, start)}/>
        <Link tab={tab} value={'"' + path + '":' + line}><mark>{text.slice(start, end)}</mark></Link></>
    })}<Text tab={tab} text={text.slice(marks.at(-1)?.end ?? 0)}/></div>
    {attachments.map(a => a.key ? <button class="chip" title={t.openAttached} onClick={() => send({ type: 'openAttachment', tab, key: a.key! })}><Icon name="file"/><span>{a.name}</span></button>
      : !names.has(a.name) && <small class={a.open ? 'open-file' : 'chip'}><Icon name={a.open ? 'eye' : a.type === 'file' ? 'file' : 'file-media'}/>{a.name}</small>)}
  </>
}

function User({ item, current, session, redraw }: Props & { item: Item<'user'> }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const sent = session.clocks.times.get(item.id)?.sent
  const from = source(item, current.id)
  // An earlier part of the conversation has no session that could continue it.
  const own = from.tab === current.id && !current.worker && !current.archived
  const actions = !own ? [] : [
    item.fork && { label: t.fork, run: () => send({ type: 'fork', ...from }) },
    item.rewind && { label: t.rewind, run: () => send({ type: 'rewind', ...from, fork: false }) },
    item.fork && item.rewind && { label: t.forkRewind, run: () => send({ type: 'rewind', ...from, fork: true }) }
  ].filter(action => !!action)
  const edit = () => {
    dialog.current?.close()
    if (session.pending || current.worker) return
    const files = mentionedFiles(item.text, item.attachments)
    session.write(item.text, files)
    session.focus = true
    session.remind = item.attachments.filter(a => !a.open).length > files.length
    session.error = ''
    redraw()
  }
  return <>
    <div class="bubble"><Sent tab={current.id} item={item}/></div>
    {item.text && <div class="userActions">
      {sent && <small>{hour(sent)}</small>}
      <button title={t.copyUser} aria-label={t.copyUser} disabled={item.text.length > 100000}
        onClick={() => send({ type: 'copy', tab: current.id, text: item.text })}><Glyph name="copy"/></button>
      {!!actions.length && <>
        <button class="go-back" popovertarget={'back-' + item.id} title={t.goBack} aria-label={t.goBack}><Glyph name="undo"/></button>
        <div class="back-menu" id={'back-' + item.id} ref={menu} popover="auto">
          {actions.map(({ label, run }) => <button onClick={() => { menu.current?.hidePopover(); run() }}>{label}</button>)}
        </div>
      </>}
      <button title={t.edit} aria-label={t.edit} disabled={current.worker || !!session.pending || item.text.length > 100000}
        onClick={() => session.text ? dialog.current?.showModal() : edit()}><Glyph name="pencil"/></button>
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
    case 'user': return item.tasks ? <div class="plain">{item.tasks.map(({ agent, title, done }) =>
      <div><Icon name={done ? 'info' : 'warning'}/> {format(done ? t.taskEnded : t.taskFailed, agent, title)}</div>)}</div> : <User {...props} item={item}/>
    case 'assistant': return <Markdown tab={source(item, tab).tab} text={item.markdown} streaming={item.streaming}/>
    case 'image': return <ImagePreview {...source(item, tab)} label={item.label}/>
    case 'thinking': case 'tool': return <StepRow {...props} {...{ item, tab, running }}/>
    case 'plan': {
      const done = item.entries.filter(e => e.status === 'completed').length
      const toggle = disclosure(props, 'plan-' + item.id, done < item.entries.length)
      return <>
        <button class="step" {...toggle}><span class="verb"><Glyph name="todo"/>{t.plan}</span>
          <span class="target">{done}/{item.entries.length}</span><Chevron open={toggle['aria-expanded']}/></button>
        <ul id={toggle['aria-controls']} hidden={!toggle['aria-expanded']}>{item.entries.map(e => <li class={e.status}>
          <span role="img" aria-label={t.tool[e.status] + (e.priority === 'high' ? ' · ' + t.high : '')}>
            <Icon name={e.status === 'completed' ? 'pass-filled' : e.status === 'in_progress' ? 'circle-filled' : 'circle-outline'}/>
          </span><div><Text tab={tab} text={e.content}/></div>
        </li>)}</ul>
      </>
    }
    case 'permission': {
      const selected = item.options[Number(item.resolved)]
      return <small><Icon name="shield"/> {item.plan ?? item.title} · {!selected ? t.cancelled : item.plan === undefined ? t[selected.kind] : selected.name}</small>
    }
    case 'question': return <small><Icon name="question"/> {item.message || t.question} · {item.state === 'answered' ? item.answers?.join(' · ') || t.answered : t.skipped}</small>
    case 'auth': return <><div>{t.signedOut}</div>
      {!props.current.worker && source(item, tab).tab === tab && <button class="primary" onClick={() => send({ type: 'login', tab })}>{t.login}</button>}</>
    case 'error': return <div role="alert"><strong><Icon name="error"/> {t.failure}</strong>
      <div class="plain">{item.message}</div>
      {item.quota && !props.current.worker && <button class="link" onClick={() => {
        props.session.panel = 'accounts'; props.redraw()
      }}>{t.change}</button>}</div>
    case 'notice': return item.boundary ? <>
      <strong class="boundary">{item.text}</strong>
      {item.lazy && <button class="loadSegment" onClick={() => send({ type: 'openSegment', tab: source(item, tab).tab })}>
        <Icon name="history"/>{t.loadSegment}</button>}
    </> : <div class="plain"><Icon name="info"/> {item.text}</div>
    case 'subagent': return <div class="step" title={item.task}><span class="verb"><Glyph name="users"/>{t.managed}</span>
      <bdi class="target">{item.name}</bdi><small class={item.state}>{agentStatus(item)}</small></div>
  }
}

function Reply({ reply: { user, parts }, item, session, current }: Props & { reply: NonNullable<Row['reply']>; item: Row['item'] }) {
  const finished = user && session.clocks.times.get(user.id)?.finished
  const time = user && duration(session.clocks.elapsed([user]))
  const disabled = parts.reduce((n, part) => n + part.length + 2, -2) > 100000
  const timing = [time, finished && hour(finished)].filter(Boolean).join(' · ')
  return <div class="reply">
    <button title={disabled ? t.copyLimit : t.reply} aria-label={t.reply} disabled={disabled}
      onClick={() => send({ type: 'copy', tab: current.id, text: parts.join('\n\n') })}><Glyph name="copy"/><span>{t.reply}</span></button>
    {item.kind === 'assistant' && <button class="bookmark" title={item.bookmark ? t.removeBookmark : t.bookmark} aria-label={t.bookmark} aria-pressed={!!item.bookmark}
      onClick={() => send({ type: 'bookmark', ...source(item, current.id), on: !item.bookmark })}><Glyph name="bookmark"/></button>}
    {timing && <small>{timing}</small>}
  </div>
}

function sameList<T>(a?: T[], b?: T[]) {
  return a === b || (!!a && !!b && a.length === b.length && a.every((item, i) => item === b[i]))
}

// Host patches replace changed items. Rows and tabs themselves are new on every
// patch, so compare the item references and the mutable UI state they depend on.
type EntryProps = Props & { row: Row; start: number; end: number; revision: number; pending: boolean; fresh: boolean }
const Entry = memo((props: EntryProps) => {
  const { row } = props
  const { item, steps, running } = row
  useClock(running && (steps ? steps.some(activeStep) : item.kind === 'thinking' && item.streaming))
  // Keep the entrance class stable for every chunk of this keyed response.
  const enter = useRef(props.fresh && item.kind === 'assistant')
  const sentTasks = item.kind === 'user' && item.tasks
  return <article id={'item-' + item.id} class={steps ? 'group' : (sentTasks ? 'notice' : item.kind) + (enter.current ? ' enter' : '')}
    data-streaming={item.kind === 'assistant' && item.streaming && running ? 'true' : undefined}
    tabIndex={item.kind === 'subagent' || (item.kind === 'assistant' && item.bookmark) ? -1 : undefined}
    aria-label={item.kind === 'assistant' || item.kind === 'image' ? t.agent : item.kind === 'user' && !sentTasks ? t.user : undefined}>
    <Message {...props}/>
    {row.reply && <Reply {...props} item={item} reply={row.reply}/>}
  </article>
}, (a, b) => a.session === b.session && a.current.id === b.current.id &&
  a.revision === b.revision && a.pending === b.pending && a.start === b.start && a.end === b.end &&
  a.row.item === b.row.item && a.row.running === b.row.running && a.row.active === b.row.active &&
  sameList(a.row.steps, b.row.steps) && a.row.reply?.user === b.row.reply?.user &&
  sameList(a.row.reply?.parts, b.row.reply?.parts))

export function Timeline(props: Props) {
  const { current, session, redraw } = props
  const { anchor, items, announcement } = session
  const list = useRef<HTMLElement>(null)
  const previousCount = useRef(items.length)
  const introduce = useRef(!session.welcomed)
  const start = Math.max(0, (anchor ?? items.length) - pageSize)
  const end = session.paged && items.length - start > pageSize ? anchor! : items.length
  const jump = (index?: number) => {
    session.page(index)
    session.scroll = 0
    session.target = 'messages'
    redraw()
  }
  const follow = () => {
    const node = list.current!
    if (session.anchor !== undefined) return
    node.scrollTop = node.scrollHeight
    session.scroll = node.scrollTop
  }
  const observer = useRef<ResizeObserver>()
  const last = useRef<Element | null>(null)
  useLayoutEffect(() => {
    const node = list.current!
    const resize = observer.current = new ResizeObserver(follow)
    resize.observe(node)
    node.scrollTop = session.scroll
    return () => resize.disconnect()
  }, [])
  useLayoutEffect(() => {
    const node = list.current!
    previousCount.current = items.length
    session.welcomed = true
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
    follow()
    // The newest message can still grow without a new patch, for example when its diagram is ready.
    if (last.current !== node.lastElementChild) {
      if (last.current) observer.current!.unobserve(last.current)
      last.current = node.lastElementChild
      if (last.current) observer.current!.observe(last.current)
    }
  })
  const provider = current.header.provider
  const welcome = !current.archived && (current.segments?.length ?? 1) <= 1 && !items.length
  return <>
    <main class={welcome ? 'welcome' : ''} id="messages" aria-label={t.messages} tabIndex={0} ref={list}
      data-running={end === items.length && (current.status === 'running' || current.status === 'stopping') ? 'true' : undefined} onLoadCapture={e => {
      if (e.target instanceof HTMLImageElement && !e.target.closest('dialog')) follow()
    }} onScroll={e => {
      const node = e.currentTarget
      const up = node.scrollTop < session.scroll
      session.scroll = node.scrollTop
      if (node.scrollHeight - node.clientHeight - node.scrollTop < 24) {
        if (end === items.length && session.anchor !== undefined) { session.page(); redraw() }
      // Content that grows also leaves the end, but then the user did not scroll.
      } else if (up) session.anchor ??= items.length
    }}>
      {welcome && <div class={introduce.current ? 'intro enter' : 'intro'}>
        <i class={'brand ' + provider} aria-hidden="true"/>
        <h1>{providerNames[provider]}</h1>
        <small>{current.status === 'starting'
          ? <><Icon name="loading"/>{t.status.starting}…</>
          : t.welcome}</small>
      </div>}
      {start > 0 && <button class="page" onClick={() => jump(start)}>{t.earlier} · {start}</button>}
      {rows(items, start, end, busy(current.status)).map(row => <Entry key={row.item.id} {...props}
        fresh={Number(row.item.id) >= previousCount.current && current.status !== 'starting'}
        row={row} start={row.steps ? Math.max(start, Number(row.item.id)) : 0}
        end={row.steps ? Math.min(end, Number(row.item.id) + row.steps.length) : 0}
        revision={session.foldRevision} pending={row.item.kind === 'user' && !!session.pending}/>)}
      {end < items.length && <button class="page" onClick={() => jump(end + pageSize >= items.length ? undefined : end + pageSize)}>
        {t.later} · {items.length - end}</button>}
    </main>
    {anchor !== undefined && items.length > anchor && <div class="jump">
      <button class="primary" onClick={() => jump()}><Icon name="arrow-down"/>{t.latest}</button></div>}
    <div class="sr" aria-live="polite" aria-atomic="true">
      {announcement?.kind === 'assistant' && <span key={announcement.id}>{announcement.markdown}</span>}
      {announcement?.kind === 'image' && <span key={announcement.id}>{announcement.label || t.image}</span>}
    </div>
  </>
}
