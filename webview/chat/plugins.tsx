import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { providerNames } from '../../src/core/types'
import type { Tab } from '../../src/chat/protocol'
import type { AvailablePlugin, PluginItem, PluginsView } from '../../src/chat/ui/protocol'
import { format, Icon, send, t } from './common'
import { Glyph } from './glyph'
import { tokenCount } from './reader'
import type { Conversation } from './state'

type Page = 'plugins' | 'builtin' | 'marketplaces'
const official = 'anthropics/claude-plugins-official'
const includes = (query: string, ...texts: (string | undefined)[]) => {
  const text = texts.join(' ').toLowerCase()
  return query.toLowerCase().split(/\s+/).every(word => text.includes(word))
}

type Panel = { tab: string; view?: PluginsView; open?: string; ask: (key?: string) => void }
function Note({ view, id }: { view?: PluginsView; id: string }) {
  const found = view?.notes[id]
  return found ? <small class={'note' + (found.failed ? ' failed' : '')} role={found.failed ? 'alert' : 'status'}>{found.text}</small> : null
}

function Row({ item, tab, view, open, ask }: Panel & { item: PluginItem }) {
  const s = t.plugins
  const [keep, setKeep] = useState(true)
  const working = !item.elsewhere && !!view?.busy.includes(item.id)
  const key = 'remove ' + item.id + ' ' + item.scope
  const act = (action: 'enable' | 'disable' | 'update' | 'configure' | 'uninstall', extra = {}) =>
    send({ type: 'plugin', tab, action, id: item.id, ...(item.scope && { scope: item.scope }), ...extra })
  const facts = [item.version, item.scope && s.scopes[item.scope], item.elsewhere && s.elsewhere].filter(Boolean).join(' · ')
  return <li class="plugin" aria-busy={working}>
    <div class="plugin-head"><b title={item.id}>{item.name}</b>
      {working && <Glyph name="loading"/>}
      <input type="checkbox" role="switch" class="switch" aria-label={format(s.toggle, item.name)} title={item.locked ? s.locked : format(s.toggle, item.name)}
        checked={item.enabled} disabled={working || item.locked || item.elsewhere}
        onClick={e => { e.preventDefault(); act(item.enabled ? 'disable' : 'enable') }}/></div>
    {item.description && <p>{item.description}</p>}
    {item.errors?.map(error => <small class="note failed">{error}</small>)}
    {!item.builtin && !(open === key && item.removable) && <div class="plugin-foot"><small>{facts}</small>
      {item.configurable && <button title={s.configure} aria-label={s.configure + ' · ' + item.name} disabled={working} onClick={() => act('configure')}><Icon name="gear"/></button>}
      {item.updatable && <button title={s.update} aria-label={s.update + ' · ' + item.name} disabled={working} onClick={() => act('update')}><Icon name="refresh"/></button>}
      {item.removable && <button class="uninstall" title={s.uninstall} aria-label={s.uninstall + ' · ' + item.name} disabled={working}
        onClick={() => { setKeep(true); ask(key) }}><Icon name="trash"/></button>}</div>}
    {open === key && item.removable && <div class="plugin-ask" role="group">
      <span>{format(item.scope === 'project' ? s.confirmProject : s.confirmUninstall, item.name)}</span>
      {view?.scopes && <label><input type="checkbox" checked={keep} onChange={e => setKeep(e.currentTarget.checked)}/>{s.keepData}</label>}
      <div class="toolbar"><button onClick={() => ask(undefined)}>{s.cancel}</button>
        <button class="primary" onClick={() => { ask(undefined); act('uninstall', view?.scopes && keep ? { keep } : {}) }}>{s.uninstall}</button></div>
    </div>}
    {!item.elsewhere && <Note view={view} id={item.id}/>}
  </li>
}

function Offer({ item, tab, view, open, ask }: Panel & { item: AvailablePlugin }) {
  const s = t.plugins
  const working = !!view?.busy.includes(item.id)
  const key = 'install ' + item.id
  const install = (scope?: string) => {
    ask(undefined)
    send({ type: 'plugin', tab, action: 'install', id: item.id, ...(scope && { scope }) })
  }
  return <li class="plugin" aria-busy={working}>
    <div class="plugin-head"><b title={item.id}>{item.name}</b>{working && <Glyph name="loading"/>}
      <button class="install" aria-label={s.install + ' · ' + item.name} aria-expanded={open === key} disabled={working}
        onClick={() => ask(open === key ? undefined : key)}>{s.install}</button></div>
    {item.description && <p title={item.description}>{item.description}</p>}
    <small>{[item.installs !== undefined && format(s.installs, tokenCount(item.installs)), (view?.marketplaces?.length ?? 0) > 1 && item.marketplace].filter(Boolean).join(' · ')}</small>
    {open === key && <div class="plugin-ask" role="group"><small>{s.trust}</small>
      {view?.scopes ? (['user', 'project', 'local'] as const).map(scope => <button key={scope} class="scope" onClick={() => install(scope)}>{s.scope[scope]}</button>)
        : <div class="toolbar"><button onClick={() => ask(undefined)}>{s.cancel}</button><button class="primary" onClick={() => install()}>{s.install}</button></div>}
    </div>}
    <Note view={view} id={item.id}/>
  </li>
}

export function Plugins({ current, session, redraw }: { current: Tab; session: Conversation; redraw: () => void }) {
  const { id: tab, header: { provider } } = current
  const s = t.plugins
  const view = session.plugins
  const dialog = useRef<HTMLDialogElement>(null)
  const [page, show] = useState<Page>('plugins')
  const [query, search] = useState('')
  const [source, setSource] = useState('')
  /** The row that asks something: `install <id>`, `remove <id> <scope>` or `market <name>`. */
  const [open, ask] = useState<string>()
  const close = () => { session.panel = undefined; redraw() }
  useLayoutEffect(() => {
    dialog.current?.showModal()
    dialog.current?.focus()
    send({ type: 'plugins', tab, query: '', reload: true })
  }, [])
  const first = useRef(true)
  useEffect(() => {
    if (first.current) { first.current = false; return }
    const timer = setTimeout(() => send({ type: 'plugins', tab, query, reload: false }), 120)
    return () => clearTimeout(timer)
  }, [query])

  const busy = (key: string) => !!view?.busy.includes(key)
  const note = (id: string) => <Note key={id} view={view} id={id}/>
  const panel = { tab, view, open, ask }
  const ready = ['idle', 'failed'].includes(current.status) && !current.header.background?.length && !current.queued && !session.pending
  const installed = view?.installed?.filter(p => !p.builtin) ?? []
  const builtin = view?.installed?.filter(p => p.builtin) ?? []
  const rows = (page === 'builtin' ? builtin : installed).filter(p => includes(query, p.name, p.id, p.description))
  const available = page === 'plugins' && view?.query === query ? view.available : undefined
  const markets = view?.marketplaces ?? []
  const typed = source.trim()
  const add = (value = typed) => {
    if (!value || busy('add')) return
    if (view?.browse) send({ type: 'marketplace', tab, action: 'add', name: value })
    else send({ type: 'plugin', tab, action: 'install', id: value })
    setSource('')
  }

  const loading = <small class="plugin-state" role="status"><Glyph name="loading"/>{s.loading}</small>
  const form = <>
    <div class="plugin-add"><input aria-label={view?.browse ? s.source : s.target} placeholder={view?.browse ? s.source : s.target} maxLength={1024} value={source}
      onInput={e => setSource(e.currentTarget.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.isComposing) add() }}/>
      <button class="primary" disabled={!typed || typed.startsWith('-') || busy('add')} onClick={() => add()}>{view?.browse ? s.add : s.install}</button></div>
    {busy('add') ? <small class="plugin-state" role="status"><Glyph name="loading"/>{s.working}</small> : view?.notes.add ? note('add') : <small>{view?.browse ? s.trustSource : s.trust}</small>}
  </>
  const tabs: [Page, string, number][] = [['plugins', s.title, installed.length], ...(provider === 'claude' ? [['builtin', s.builtin, builtin.length] as [Page, string, number]] : []),
    ...(view?.browse ? [['marketplaces', s.marketplaces, markets.length] as [Page, string, number]] : [])]

  return <dialog ref={dialog} class="routing plugins" closedby="any" tabIndex={-1} onClose={close} aria-labelledby="plugins-title">
    <div class="toolbar"><strong id="plugins-title"><i class={'brand ' + provider} aria-hidden="true"/>{s.title}</strong>
      <button class="dismiss" aria-label={t.dismiss} onClick={close}><Icon name="close"/></button></div>
    <small>{providerNames[provider]} · {current.header.account}{view?.shared && ' · ' + s.shared}</small>
    {view?.restart && <div class="plugin-restart" role="status"><span>{s.restart}</span>
      <button class="primary" disabled={!ready} title={ready ? s.restartHelp : s.restartWait} onClick={() => { close(); send({ type: 'restart', tab }) }}>{s.restartNow}</button></div>}
    {tabs.length > 1 && <div class="plugin-tabs" role="group" aria-label={s.title}>{tabs.map(([id, name, count]) =>
      <button key={id} aria-pressed={page === id} onClick={() => { show(id); ask(undefined) }}>{name}{!!count && <b class="worker-count">{count}</b>}</button>)}</div>}
    <div class="plugin-body">
      {view?.error && <div class="plugin-state"><small class="note failed" role="alert">{view.error}</small>
        <button onClick={() => send({ type: 'plugins', tab, query, reload: true })}>{s.retry}</button></div>}
      {page === 'marketplaces' ? <>
        {form}
        {!view?.marketplaces ? !view?.error && loading : !markets.length && <small>{s.noMarketplaces}</small>}
        {provider === 'claude' && view?.marketplaces && !markets.some(m => m.source === official) && !busy('add') &&
          <button class="link" onClick={() => add(official)}>{s.addOfficial}</button>}
        <ul>{markets.map(m => { const key = 'market:' + m.name; return <li key={key} class="plugin" aria-busy={busy(key)}>
          <div class="plugin-head"><b>{m.name}</b>{busy(key) && <Glyph name="loading"/>}
            {m.refreshable && <button title={s.refresh} aria-label={s.refresh + ' · ' + m.name} disabled={busy(key)}
              onClick={() => send({ type: 'marketplace', tab, action: 'update', name: m.name })}><Icon name="refresh"/></button>}
            {m.removable && <button title={s.removeMarketplace} aria-label={s.removeMarketplace + ' · ' + m.name} disabled={busy(key)}
              onClick={() => ask('market ' + m.name)}><Icon name="trash"/></button>}</div>
          {m.source && <p>{m.source}</p>}
          {open === 'market ' + m.name && <div class="plugin-ask" role="group"><span>{format(s.confirmMarketplace, m.name)}</span>
            <div class="toolbar"><button onClick={() => ask(undefined)}>{s.cancel}</button>
              <button class="primary" onClick={() => { ask(undefined); send({ type: 'marketplace', tab, action: 'remove', name: m.name }) }}>{s.removeMarketplace}</button></div></div>}
          {note(key)}</li> })}</ul>
      </> : <>
        {(view?.browse || installed.length + builtin.length > 5) && <input type="search" aria-label={s.search} placeholder={s.search} value={query} maxLength={256}
          onInput={e => { search(e.currentTarget.value); ask(undefined) }}/>}
        {view && !view.browse && form}
        {/* A removed plugin has no row of its own. */}
        {page === 'plugins' && Object.keys(view?.notes ?? {}).filter(key => key !== 'add' && !key.startsWith('market:') &&
          !view?.installed?.some(p => p.id === key && !p.elsewhere) && !available?.items.some(p => p.id === key)).map(note)}
        {!view?.installed ? !view?.error && loading : <>
          {page === 'plugins' && !!rows.length && <small class="plugin-section">{s.installed}</small>}
          {!rows.length && (query ? !available?.total && <small>{s.noMatch}</small> : page === 'plugins' && <small>{s.none}</small>)}
          <ul>{rows.map((item, i) => <Row key={item.id + item.scope + (item.elsewhere ? i : '')} item={item} {...panel}/>)}</ul>
        </>}
        {page === 'plugins' && view?.browse && view.installed && (!available ? !view.error && <small class="plugin-state" role="status"><Glyph name="loading"/>{s.loadingAvailable}</small> :
          !available.total ? !query && !markets.length && <button class="link" onClick={() => show('marketplaces')}>{s.noMarketplaces}</button> : <>
            <small class="plugin-section">{s.available}</small>
            <ul>{available.items.map(item => <Offer key={item.id} item={item} {...panel}/>)}</ul>
            {available.total > available.items.length && <small>{format(s.more, available.items.length, available.total)}</small>}
          </>)}
      </>}
    </div>
  </dialog>
}
