import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import type { Tab } from '../../src/chat/protocol'
import { countdown, localTime, percent, windowLabel } from '../format'
import { Popup } from './popup'
import { Icon, send, t } from './common'
import type { Conversation } from './state'

export function Tabs({ tabs, active }: { tabs: Tab[]; active: string }) {
  const bar = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const node = bar.current!
    const reveal = () => node.querySelector('.active')?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
    const observer = new ResizeObserver(reveal)
    observer.observe(node)
    reveal()
    return () => observer.disconnect()
  }, [active])
  return <div class="tabs"><nav aria-label={t.tabs} ref={bar}>
    {tabs.map(({ id, label, status, header }, index) => <span key={id} class={id === active ? 'active' : ''}>
      <button aria-pressed={id === active} aria-label={label + ' · ' + t.status[status]} title={label + ' · ' + t.status[status]}
        onClick={() => send({ type: 'select', tab: id })} onKeyDown={e => {
          if (e.key === 'Delete') return send({ type: 'close', tab: id })
          const next = e.key === 'ArrowLeft' ? index - 1 : e.key === 'ArrowRight' ? index + 1 :
            e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : undefined
          if (next === undefined) return
          e.preventDefault()
          const position = (next + tabs.length) % tabs.length
          bar.current?.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')[position]?.focus()
          send({ type: 'select', tab: tabs[position].id })
        }}>
        <i class={'brand ' + header.provider} aria-hidden="true"/><b>{header.account}</b>
        <i class={'dot ' + status} role="img" aria-label={t.status[status]}/>
      </button>
      <button aria-label={t.close + ' · ' + label} title={t.close} onClick={() => send({ type: 'close', tab: id })}>
        <Icon name="close"/></button>
    </span>)}
  </nav>
    <button aria-label={t.newTab} title={t.newTab} onClick={() => send({ type: 'new' })}><Icon name="add"/></button>
  </div>
}

function Usage({ windows }: Pick<Tab['header'], 'windows'>) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000)
    return () => clearInterval(timer)
  }, [])
  const u = t.usage
  const live = windows?.filter(w => !w.resetsAt || w.resetsAt > now) ?? []
  if (!live.length) return null
  const summary = live.slice(0, 2).map(w => <span class="meter">
    <span>{windowLabel(w, u.duration)}</span>
    {w.usedPercent != null ? <><progress max={100} value={w.usedPercent}/>{percent(w.usedPercent)}</> :
      <span>{w.remainingAmount != null ? w.remainingAmount + ' ' + u.remaining : u.noData}</span>}
  </span>)
  return <div class="usage"><Popup id="limits" title={t.usageLabel} label={<>
    {summary}
    {live.length > 1 && <span class="brief">+{live.length - 1}</span>}
    {live.length > 2 && <span class="full">+{live.length - 2}</span>}
  </>}>{live.map(w => {
    const { usedPercent: value, resetsAt: at, remainingAmount } = w
    const label = windowLabel(w, u.duration)
    const amount = value != null ? percent(value) + ' ' + u.used :
      remainingAmount != null ? remainingAmount + ' ' + u.remaining : u.noData
    const reset = at && at > now ? countdown(at - now, u) : u.elapsed
    const title = [label, w.disabled && u.disabled, amount, at && (at > now ? u.reset + ' ' : '') + reset,
      at && localTime(at, now, 'vi')].filter(Boolean).join(' · ')
    return <div key={w.key}>{title}</div>
  })}</Popup></div>
}

export function Mode({ current }: { current: Tab }) {
  const { id: tab, header: { modes, mode } } = current
  const label = (id: string) => id === 'default' ? t.manual : id === 'plan' ? t.plan : id === 'read-only' ? t.readOnly : id
  if (!mode) return null
  return modes && modes.length > 1 ?
    <select class="mode" aria-label={t.mode} title={t.mode + ' · ' + label(mode)} disabled={current.status !== 'idle'} value={mode}
      onChange={e => send({ type: 'setMode', tab, mode: e.currentTarget.value })}>
      {modes.map(m => <option key={m.id} value={m.id}>{label(m.id)}</option>)}
    </select> : <span class="mode">{label(mode)}</span>
}

export function Header({ current, session }: { current: Tab; session: Conversation }) {
  const { id: tab, header: h } = current
  const dialog = useRef<HTMLDialogElement>(null)
  const [showing, setShowing] = useState(false)
  const idle = current.status === 'idle'
  useLayoutEffect(() => { if (!idle) dialog.current?.close() }, [idle])
  return <header>
    <div class="toolbar">
      <button class="account" title={h.account + ' · ' + t.change} aria-label={h.account + ' · ' + t.change} onClick={() => send({ type: 'new' })}>
        <Icon name="account"/><strong>{h.account}</strong><Icon name="chevron-down"/>
      </button>
      {h.plan && <b class="badge" title={h.plan}>{h.plan}</b>}
      {!!h.windows?.length && <Usage windows={h.windows}/>}
      <button class="resume" disabled={!current.canResume} title={h.provider === 'antigravity' ? t.noResume : t.resume}
        aria-label={t.resume} onClick={() => send({ type: 'resume', tab })}><Icon name="terminal"/><span>{t.resume}</span></button>
      <button class="history" disabled={!idle} title={t.history} aria-label={t.history} onClick={() => {
        session.entries = undefined
        setShowing(true)
        dialog.current?.showModal()
        send({ type: 'history', tab })
      }}><Icon name="history"/></button>
    </div>
    <dialog ref={dialog} aria-label={t.history} onClose={() => setShowing(false)}>
      <div class="toolbar"><strong>{t.history}</strong>
        <button title={t.dismiss} aria-label={t.dismiss} onClick={() => dialog.current?.close()}><Icon name="close"/></button></div>
      {!showing || !session.entries ? t.loading : !session.entries.length ? t.noHistory : session.entries.map(entry =>
        <button key={entry.id} class="record" onClick={() => {
          dialog.current?.close()
          send({ type: 'load', tab, id: entry.id })
        }}>{entry.title}{entry.updatedAt && <small>{new Date(entry.updatedAt).toLocaleString('vi')}</small>}</button>)}
    </dialog>
  </header>
}

export function Model({ current }: { current: Tab }) {
  const { id: tab, header: h } = current
  const idle = current.status === 'idle'
  const model = h.models?.find(m => m.id === h.model)?.name ?? h.model
  return <>{h.modelOption && h.models?.length ? <select class="model" aria-label={t.model} title={model || t.model}
        disabled={!idle} value={h.model ?? ''} onChange={e => send({ type: 'setOption', tab, id: h.modelOption!, value: e.currentTarget.value })}>
        {!h.models.some(m => m.id === h.model) && <option disabled value={h.model ?? ''}>{model || t.model}</option>}
        {h.models.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
      </select> : model && <span class="model" title={model}>{model}</span>}</>
}
