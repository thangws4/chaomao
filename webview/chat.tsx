import { render } from 'preact'
import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { fileLinks } from '../src/core/links'
import type { ChatItem } from '../src/chat/model'
import { applyPatch, type ClientMessage, type HostMessage, type Strings, type Tab } from '../src/chat/protocol'
import './chat.css'

declare function acquireVsCodeApi(): {
  postMessage(message: ClientMessage): void
  setState(state: { tabs: string[]; active: string }): void
}
const api = acquireVsCodeApi()
const send = (message: ClientMessage) => api.postMessage(message)
const histories = new Map<string, ChatItem[]>()
const drafts = new Map<string, string>()
let strings: Strings
let enterToSend = true
let currentTab = ''
let append: ((text: string) => void) | undefined

function Text({ tab, text }: { tab: string; text: string }) {
  const links = fileLinks(text)
  return <>{links.map(({ start, value }, index) => <>
    {text.slice(links[index - 1]?.end ?? 0, start)}
    <button class="link" onClick={() => send({ type: 'link', tab, value })}>{value}</button>
  </>)}{text.slice(links.at(-1)?.end ?? 0)}</>
}

function Message({ item, tab, first, readOnly }: { item: ChatItem; tab: string; first: boolean; readOnly: boolean }) {
  const t = strings
  switch (item.kind) {
    case 'user': return <><strong>{t.user}</strong><div>{item.text}</div></>
    case 'assistant': return <><strong>{t.agent}</strong><div><Text text={item.markdown} tab={tab}/></div></>
    case 'thinking': return <details><summary>{t.thinking}</summary>{item.text}</details>
    case 'tool': return <details><summary>{item.title} · {t.tool[item.status]}</summary>
      {item.locations.map(l => <div><Text tab={tab} text={JSON.stringify(l.path) + ':' + (l.line ?? 1)}/></div>)}
      {item.output}</details>
    case 'plan': return <><strong>{t.plan}</strong>{item.entries.map(e =>
      <div>{e.status === 'completed' ? '✓' : '○'} {e.content}</div>)}</>
    case 'permission': return <><strong>{t.permission}</strong><div>{item.title}</div>
      {item.resolved === undefined ? item.options.map(({ kind, name }, option) =>
        <button disabled={!first} title={name} data-kind={kind}
          onClick={() => send({ type: 'permission', tab, id: item.id, option })}>{readOnly && kind === 'reject_once' ? t.rejectCancel : t[kind]}</button>) :
        <small>{item.options[Number(item.resolved)] ? t[item.options[Number(item.resolved)].kind] : t.cancelled}</small>}</>
    case 'auth': return <><div>{t.signedOut}</div>
      <button onClick={() => send({ type: 'login', tab })}>{t.login}</button></>
    case 'error': return <div role="alert">{item.message}</div>
    case 'notice': return <small>{item.text}</small>
    case 'subagent': return <div>{item.name} · {item.task} · {item.state}</div>
  }
}

function Conversation({ current, items }: { current: Tab; items: ChatItem[] }) {
  const tab = current.id
  const [draft, setDraft] = useState(drafts.get(tab) ?? '')
  useLayoutEffect(() => {
    currentTab = tab
    append = text => {
      const value = [drafts.get(tab), text].filter(Boolean).join('\n')
      if (value.length > 100000) return
      drafts.set(tab, value)
      setDraft(value)
      document.querySelector('textarea')?.focus()
    }
    return () => { append = undefined }
  }, [tab])
  const [offset, setOffset] = useState(0)
  const list = useRef<HTMLElement>(null)
  const bottom = useRef(true)
  const first = items.find(i => i.kind === 'permission' && i.resolved === undefined)
  const end = items.length - offset
  const start = Math.max(0, end - 300)
  useLayoutEffect(() => {
    const node = list.current
    if (node && bottom.current) node.scrollTop = node.scrollHeight
  }, [items, offset])
  useLayoutEffect(() => {
    if (first) {
      setOffset(Math.max(0, items.length - Number(first.id) - 300))
      list.current?.querySelector<HTMLButtonElement>('.permission button:enabled')?.focus()
    }
  }, [first?.id])
  const running = ['running', 'permission', 'stopping'].includes(current.status)
  const canQueue = current.status === 'running' && !current.queued
  const submit = () => {
    if (!draft.trim() || (current.status !== 'idle' && !canQueue)) return
    send({ type: canQueue ? 'enqueue' : 'prompt', tab, text: draft })
    setDraft('')
    drafts.delete(tab)
    setOffset(0)
    bottom.current = true
  }
  return <>
    <main ref={list} onScroll={e => {
      const node = e.currentTarget
      bottom.current = node.scrollHeight - node.scrollTop - node.clientHeight < 32
    }}>
      {start > 0 && <button onClick={() => setOffset(offset + 300)}>{strings.earlier}</button>}
      {items.slice(start, end).map(item => <article key={item.id} class={item.kind}>
        <Message tab={tab} item={item} first={first === item} readOnly={current.readOnly}/>
      </article>)}
      {offset > 0 && <button onClick={() => setOffset(Math.max(0, offset - 300))}>{strings.later}</button>}
    </main>
    <aside>
      {current.canResume && <button onClick={() => send({ type: 'resume', tab })}>{strings.resume}</button>}
      {current.status !== 'starting' && current.status !== 'failed' &&
        <strong>{current.readOnly ? strings.readOnly : strings.manual} · </strong>}
      {strings.safety}
    </aside>
    <footer>
      <small role="status">{strings.status[current.status]}</small>
      <textarea rows={3} maxLength={100000} value={draft} placeholder={strings.input} aria-label={strings.input}
        onInput={e => { setDraft(e.currentTarget.value); drafts.set(tab, e.currentTarget.value) }}
        onKeyDown={e => {
          if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && (enterToSend || e.ctrlKey || e.metaKey)) { e.preventDefault(); submit() }
        }}/>
      <div>
        {current.queued && <small>{strings.queued}</small>}
        {canQueue && !!draft.trim() && <button onClick={submit}>{strings.enqueue}</button>}
        {running ? <button disabled={current.status === 'stopping'} onClick={() => send({ type: 'cancel', tab })}>{strings.stop}</button>
          : <button disabled={current.status !== 'idle' || !draft.trim()} onClick={submit}>{strings.send}</button>}
      </div>
    </footer>
  </>
}

function App({ tabs, active }: { tabs: Tab[]; active: string }) {
  const current = tabs.find(t => t.id === active)
  return <>
    <nav>{tabs.map(({ id, label, status }) => <span key={id} class={id === active ? 'active' : ''}>
      <button aria-pressed={id === active} onClick={() => send({ type: 'select', tab: id })}>
        <i class={status} title={strings.status[status]}/>{label}</button>
      <button aria-label={strings.close} onClick={() => send({ type: 'close', tab: id })}>×</button>
    </span>)}<button aria-label={strings.newTab} onClick={() => send({ type: 'new' })}>+</button></nav>
    {current && <Conversation key={active} current={current} items={histories.get(active) ?? []}/>}
  </>
}

window.addEventListener('message', ({ data }: MessageEvent<HostMessage>) => {
  if (data.type === 'settings') { enterToSend = data.enterToSend; return }
  if (data.type === 'selection') {
    if (currentTab === data.tab && append) append(data.text)
    else drafts.set(data.tab, [drafts.get(data.tab), data.text].filter(Boolean).join('\n'))
    return
  }
  if (data.type === 'snapshot') {
    histories.clear()
    strings = data.strings
  } else if (data.type !== 'patch' || !strings) return
  const { tabs, active, patches } = data
  const ids = tabs.map(t => t.id)
  for (const id of histories.keys()) if (!ids.includes(id)) { histories.delete(id); drafts.delete(id) }
  for (const patch of patches) histories.set(patch.tab, applyPatch(histories.get(patch.tab) ?? [], patch))
  api.setState({ tabs: ids, active })
  render(<App tabs={tabs} active={active}/>, document.body)
})
send({ type: 'ready' })
