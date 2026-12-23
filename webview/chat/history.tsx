import type { Ref } from 'preact'
import { useState } from 'preact/hooks'
import type { HistoryEntry } from '../../src/chat/protocol'
import { format, Icon, send, t } from './common'
import { sessionGroups } from './reader'

const clock = new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit' })
const weekday = new Intl.DateTimeFormat('en', { weekday: 'short' })
const day = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' })
const dated = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric' })

export function History({ tab, dialog, entries, load }: {
  tab: string; dialog: Ref<HTMLDialogElement>; entries?: HistoryEntry[]; load: (id: string) => void
}) {
  const [query, search] = useState('')
  const [show, toggle] = useState(false)
  const archived = entries?.filter(e => e.archived).length ?? 0
  const now = new Date()
  const groups = sessionGroups(entries ?? [], query, now, show)
  const time = (date: Date, group?: string) => group === 'today' || group === 'yesterday' ? clock.format(date)
    : group === 'week' ? weekday.format(date) : (date.getFullYear() === now.getFullYear() ? day : dated).format(date)
  return <dialog class="sessions" closedby="any" ref={dialog} aria-label={t.history} onClose={() => { search(''); toggle(false) }} onKeyDown={e => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    const stops = [...e.currentTarget.querySelectorAll<HTMLElement>('input,.record,.archives')]
    const active = document.activeElement
    const row = active?.matches('.manage') ? active.previousElementSibling : active
    e.preventDefault()
    stops[stops.indexOf(row as HTMLElement) + (e.key === 'ArrowDown' ? 1 : -1)]?.focus()
  }}>
    <div class="toolbar"><strong>{t.history}</strong>
      <button title={t.dismiss} aria-label={t.dismiss} onClick={e => e.currentTarget.closest('dialog')?.close()}><Icon name="close"/></button></div>
    <label><Icon name="search"/><input aria-label={t.searchSessions} placeholder={t.searchSessions}
      value={query} onInput={e => search(e.currentTarget.value)}/></label>
    <div class="session-list">
      {!groups.length && (!archived || !!query.trim()) && <small class="empty" role="status">{!entries ? t.loading : entries.length ? t.noResults : t.noHistory}</small>}
      {groups.map(({ name, when, items }) => <section key={when ?? 'group-' + name} aria-label={when ? t.when[when] : name}>
        <small aria-hidden="true">{when ? t.when[when] : name}</small>
        {items.map(({ entry: { id, title, open, unread, archived }, date }) => <div key={id} class="session-row">
          <button class="record" title={title} onClick={() => load(id)}>
            {unread && <><i class="dot" aria-hidden="true"/><b class="sr">{t.unread}</b></>}
            <span>{unread ? <strong>{title}</strong> : title}</span>
            {archived && <b class="chip">{t.archivedSession}</b>}
            {open && <b class="chip">{t.openSession}</b>}
            {date && <time dateTime={date.toISOString()} title={date.toLocaleString('en')}>{time(date, when)}</time>}
          </button>
          <button class="manage" aria-label={format(t.manageSession, title)} title={format(t.manageSession, title)}
            onClick={() => send({ type: 'manage', tab, id })}><Icon name="ellipsis"/></button>
        </div>)}
      </section>)}
      {!!archived && !query.trim() && <button class="archives" onClick={() => toggle(!show)}>
        {format(show ? t.hideArchived : t.showArchived, archived)}</button>}
    </div>
  </dialog>
}
