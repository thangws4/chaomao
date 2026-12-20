import { nextTab } from '../src/terminalPanel/state'
import { render } from 'preact'
import { providerNames, type ProviderId } from '../src/core/types'
import type { ClientMessage, Model, Strings, TabView } from '../src/terminalPanel/protocol'
import { UsageBar } from './components/UsageBar'

const paths = {
  claude: 'M12 2v20M2 12h20M5 5l14 14M5 19 19 5M9 4l6 16M4 9l16 6M4 15l16-6M9 20l6-16',
  codex: 'M8 4h8l6 8-6 8H8l-6-8zM8 9l3 3-3 3m5 0h3',
  antigravity: 'M2 19C8 19 7 5 12 5s4 14 10 14M11 15h2'
}
function Logo({ provider }: { provider: ProviderId }) {
  return <svg aria-hidden="true" class={provider} viewBox="0 0 24 24" width="16" height="16" stroke="currentColor"
    stroke-width="2.5" stroke-linecap="round" fill="none"><path d={paths[provider]}/></svg>
}
function status(t: TabView, s: Strings) {
  return s[t.status] + (t.code === undefined ? '' : ' (' + t.code + ')')
}

export function bars(model: Model, s: Strings, language: string, send: (m: ClientMessage) => void) {
  const { tabs, active, header, collapsed } = model
  const selected = tabs.find(t => t.tab === active)
  const now = Date.now()
  const strip = <nav>
    <div role="tablist" aria-label={s.tabs} onKeyDown={e => {
      if (!active || (e.target as HTMLElement).getAttribute('role') !== 'tab') return
      const ids = tabs.map(t => t.tab)
      const tab = e.key === 'Home' ? ids[0] : e.key === 'End' ? ids.at(-1) :
        e.key === 'ArrowRight' ? nextTab(ids, active, 1) : e.key === 'ArrowLeft' ? nextTab(ids, active, -1) : undefined
      if (tab) { e.preventDefault(); e.stopPropagation(); send({ type: 'select', tab }) }
    }}>{tabs.map(t => {
      const tab = t.tab
      const title = [t.cwd, t.started && new Date(t.started).toLocaleString(language), status(t, s)].filter(Boolean).join('\n')
      return <div class={'tab ' + t.status} key={tab} title={title}
        onMouseDown={e => { if (e.button === 1) e.preventDefault() }}
        onAuxClick={e => { if (e.button === 1) send({ type: 'close', tab }) }}>
        <button role="tab" id={'tab-' + tab} aria-controls="terminal" tabIndex={tab === active ? 0 : -1}
          aria-label={providerNames[t.provider] + ' · ' + t.label + ', ' + status(t, s)}
          onMouseDown={e => e.preventDefault()} aria-selected={tab === active} onClick={() => send({ type: 'select', tab })}>
          <Logo provider={t.provider}/><span>{providerNames[t.provider]} · {t.label}</span>
          <i role="img" aria-label={status(t, s)}/>{t.code !== undefined && <small>{t.code}</small>}
        </button>
        <button class="close" title={s.close} aria-label={s.close + ' · ' + t.label}
          onClick={() => send({ type: 'close', tab })}>×</button>
      </div>
    })}</div>
    <button class="new" title={s.newTab} aria-label={s.newTab} onClick={() => send({ type: 'new' })}>+</button>
  </nav>
  const tab = selected?.tab
  const terminal = document.getElementById('terminal')!
  terminal.setAttribute('role', 'tabpanel')
  if (tab) terminal.setAttribute('aria-labelledby', 'tab-' + tab)
  const toggle = collapsed ? s.expand : s.collapse
  const info = tab && selected && header && <header>
    <div class="identity">
      <button title={toggle} aria-label={toggle} aria-expanded={!collapsed}
        onClick={() => send({ type: 'toggle' })}>{collapsed ? '▸' : '▾'}</button>
      <Logo provider={selected.provider}/><strong title={selected.label}>{selected.label}</strong>
      {!collapsed && header.email && <span class="email" title={header.email}>{header.email}</span>}
      {header.plan && <span class="plan">{header.plan}</span>}
      <div class="tools">
        <button class="switch" title={s.change} aria-label={s.change} onClick={() => send({ type: 'switch', tab })}>⇄</button>
        <button class="restart" title={s.restart} aria-label={s.restart} onClick={() => send({ type: 'restart', tab })}>↻</button>
        <button title={s.native} aria-label={s.native} onClick={() => send({ type: 'native', tab })}>⧉</button>
        <button title={s.stop} aria-label={s.stop} disabled={selected.status !== 'running'}
          onClick={() => send({ type: 'interrupt', tab })}>■</button>
      </div>
    </div>
    {!collapsed && <div class="limits">
      {header.status !== 'ok' && <span role="status">{header.status ? s.statuses[header.status] : s.pending}</span>}
      {header.windows.map(w => <UsageBar key={w.key} limit={w} strings={s} now={now} language={language}/>)}
    </div>}
  </header>
  render(<>{strip}{info}</>, document.getElementById('bar')!)
  render(selected && tab ? <>
    {!selected.live && <div class="ended" role="status">{status(selected, s)}
      <button onClick={() => send({ type: 'restart', tab })}>{s.restart}</button></div>}
    <footer>
      <span class="cwd" title={selected.cwd}>{selected.shortCwd}</span>
      <span>{status(selected, s)}{selected.live && selected.code !== undefined && ' · ' + s.shell}</span>
      {selected.version && <span>{providerNames[selected.provider]} {selected.version}</span>}
      <button class="native" onClick={() => send({ type: 'native', tab })}>{s.native}</button>
    </footer>
  </> : null, document.getElementById('bottom')!)
}
