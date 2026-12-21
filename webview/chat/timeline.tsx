import { memo } from 'preact/compat'
import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import type { ChatItem } from '../../src/chat/model'
import type { Tab } from '../../src/chat/protocol'
import { Icon, send, t } from './common'
import { Link, Markdown, Text } from './markdown'

const icons = { read: 'book', edit: 'edit', delete: 'trash', move: 'go-to-file', search: 'search', execute: 'terminal',
  think: 'lightbulb', fetch: 'globe', switch_mode: 'settings-gear', other: 'tools' }

function Tool({ item, tab }: { item: Extract<ChatItem, { kind: 'tool' }>; tab: string }) {
  return <>
    <details>
      <summary><Icon name={icons[item.toolKind] ?? icons.other}/><span title={item.title}>{item.title}</span>
        <small class={item.status}>{t.tool[item.status]}</small></summary>
      {item.locations.map(({ path, line }) => {
        const row = line && line > 0 ? line : 1
        return <div><Link tab={tab} value={'"' + path + '":' + row}>{path}:{row}</Link></div>
      })}
      {item.output && <pre tabIndex={0}><Text tab={tab} text={item.output}/></pre>}
      {!item.locations.length && !item.output && <div class="plain">{item.title}</div>}
    </details>
    {item.diffs?.map(({ path, added, removed }, index) => <div class="diff">
      <Link tab={tab} value={'"' + path + '":1'}>{path}</Link>
      <b class="added">+{added}</b><b class="removed">−{removed}</b>
      <button onClick={() => send({ type: 'openDiff', tab, id: item.id, index })}><Icon name="diff"/>{t.diff}</button>
    </div>)}
  </>
}

function Permission({ item, tab, first, readOnly }: {
  item: Extract<ChatItem, { kind: 'permission' }>; tab: string; first: boolean; readOnly: boolean
}) {
  const selected = item.resolved !== undefined && item.options[Number(item.resolved)]
  if (item.resolved !== undefined) return <small><Icon name="shield"/> {item.title} · {selected ? t[selected.kind] : t.cancelled}</small>
  const choose = (option: number) => {
    if (first && item.options[option]) send({ type: 'permission', tab, id: item.id, option })
  }
  return <div class={first ? 'request' : 'waiting'} role="group" tabIndex={-1} aria-label={t.permission + ' · ' + item.title}
    onKeyDown={e => {
      if (!first || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.isComposing || !/^[1-4]$/.test(e.key)) return
      e.preventDefault()
      choose(Number(e.key) - 1)
    }}>
    <strong><Icon name="shield"/>{first ? t.permission : t.waitPermission}</strong>
    <div class="plain">{item.title}</div>
    {first && <>
      {readOnly && <small>{t.codexWarning}</small>}
      {item.options.some(o => o.kind === 'allow_always') && <small>{t.lasting}</small>}
      <div class="options">{item.options.map(({ kind, name }, option) =>
        <button title={name} data-kind={kind} aria-keyshortcuts={option < 4 ? String(option + 1) : undefined}
          onClick={() => choose(option)}>
          {option < 4 && <kbd>{option + 1}</kbd>}
          {t[kind]}{item.options.filter(o => o.kind === kind).length > 1 && ' · ' + name}
        </button>)}</div>
    </>}
  </div>
}

const Message = memo(function Message({ item, tab, first, readOnly }: {
  item: ChatItem; tab: string; first: boolean; readOnly: boolean
}) {
  switch (item.kind) {
    case 'user': return <><strong>{t.user}</strong><div class="plain"><Text tab={tab} text={item.text}/></div>
      {item.attachments.map(a => <small class="chip"><Icon name={a.type === 'file' ? 'file' : 'file-media'}/>{a.name}</small>)}</>
    case 'assistant': return <><strong><Icon name="sparkle"/>{t.agent}</strong>
      <Markdown tab={tab} text={item.markdown}/></>
    case 'thinking': return <details><summary>{t.thinking}{item.streaming && '…'}</summary><div class="plain">{item.text}</div></details>
    case 'tool': return <Tool tab={tab} item={item}/>
    case 'plan': return <><strong><Icon name="checklist"/>{t.plan}</strong>
      <ul>{item.entries.map(e => <li class={e.status}>
        <span role="img" aria-label={t.tool[e.status]}><Icon name={e.status === 'completed' ? 'check' :
          e.status === 'in_progress' ? 'circle-filled' : 'circle-outline'}/></span><Text tab={tab} text={e.content}/>
      </li>)}</ul></>
    case 'permission': return <Permission {...{ item, tab, first, readOnly }}/>
    case 'auth': return <><div>{t.signedOut}</div>
      <button class="primary" onClick={() => send({ type: 'login', tab })}>{t.login}</button></>
    case 'error': return <div role="alert"><Icon name="error"/> {item.message}
      <button class="link" onClick={() => send({ type: 'new' })}>{t.change}</button></div>
    case 'notice': return <div class="plain"><Icon name="info"/> {item.text}</div>
    case 'subagent': return <><strong><Icon name="organization"/>{t.subagent} · {item.name}</strong>
      <small>{{
        pending: t.tool.pending, completed: t.tool.completed, failed: t.tool.failed, running: t.tool.in_progress,
        cancelled: t.cancelled, disconnected: t.disconnected, idle: t.idle, requires_action: t.requiresAction, unknown: t.unknown
      }[item.state]}</small><div>{item.task}</div></>
  }
})

const page = 300
export function Timeline({ current, items, announcement }: { current: Tab; items: ChatItem[]; announcement?: ChatItem }) {
  const list = useRef<HTMLElement>(null)
  // A fixed end index keeps older pages stable as the tail continues to grow.
  const [anchor, setAnchor] = useState<number>()
  const start = Math.max(0, (anchor ?? items.length) - page)
  const fits = items.length - start <= page
  const end = fits ? items.length : anchor ?? items.length
  const unread = anchor !== undefined && items.length > anchor
  const first = items.find(i => i.kind === 'permission' && i.resolved === undefined)
  const lastRequest = useRef<string>()
  const jump = (index?: number) => {
    setAnchor(index)
    const node = list.current!
    node.focus({ preventScroll: true })
    node.scrollTop = index === undefined ? node.scrollHeight : 0
  }
  useLayoutEffect(() => {
    const node = list.current!
    if (anchor === undefined) node.scrollTop = node.scrollHeight
    const request = node.querySelector<HTMLElement>('.request')
    if (first && first.id !== lastRequest.current) {
      if (!request) {
        setAnchor(Math.min(items.length, Number(first.id) + 1))
        return
      }
      request.focus({ preventScroll: true })
      request.scrollIntoView({ block: 'nearest' })
    } else if (!first && lastRequest.current && document.activeElement === document.body) {
      document.querySelector('textarea')?.focus()
    }
    lastRequest.current = first?.id
  }, [items, anchor])
  useLayoutEffect(() => {
    if (anchor !== undefined) return
    const node = list.current!
    const resize = new ResizeObserver(() => { node.scrollTop = node.scrollHeight })
    resize.observe(node)
    return () => resize.disconnect()
  }, [anchor])
  return <>
    <main aria-label={t.messages} tabIndex={0} ref={list} onScroll={e => {
      const node = e.currentTarget
      if (node.scrollHeight - node.clientHeight - node.scrollTop < 24) {
        if (fits) setAnchor(undefined)
      } else if (anchor === undefined) setAnchor(items.length)
    }}>
      {!items.length && <div class="empty"><Icon name="comment-discussion"/><strong>{t.empty}</strong><p>{t.hint}</p></div>}
      {start > 0 && <button class="page" onClick={() => jump(start)}>{t.earlier} · {start}</button>}
      {items.slice(start, end).map(item => <article key={item.id} class={item.kind}>
        <Message tab={current.id} item={item} first={item === first} readOnly={current.readOnly}/>
      </article>)}
      {end < items.length && <button class="page" onClick={() => jump(end + page >= items.length ? undefined : end + page)}>
        {t.later} · {items.length - end}</button>}
    </main>
    {unread && <div class="jump"><button class="primary" onClick={() => jump()}><Icon name="arrow-down"/>{t.latest}</button></div>}
    <div class="sr" aria-live="polite" aria-atomic="true">
      {announcement?.kind === 'assistant' && <span key={announcement.id}>{announcement.markdown}</span>}
    </div>
  </>
}
