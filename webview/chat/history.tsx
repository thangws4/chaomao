import type { Ref } from 'preact'
import { useState } from 'preact/hooks'
import type { HistoryEntry } from '../../src/chat/protocol'
import { Icon, t } from './common'
import { sessionGroups } from './reader'

const clock = new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit' })
const weekday = new Intl.DateTimeFormat('en', { weekday: 'short' })
const day = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' })
const dated = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric' })

export function History({ dialog, entries, load }: {
  dialog: Ref<HTMLDialogElement>; entries?: HistoryEntry[]; load: (id: string) => void
}) {
  const [query, search] = useState('')
  const now = new Date()
  const groups = sessionGroups(entries ?? [], query, now)
  const time = (date: Date, group: string) => group === 'today' || group === 'yesterday' ? clock.format(date)
    : group === 'week' ? weekday.format(date) : (date.getFullYear() === now.getFullYear() ? day : dated).format(date)
  return <dialog class="sessions" closedby="any" ref={dialog} aria-label={t.history} onClose={() => search('')} onKeyDown={e => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    const stops = [...e.currentTarget.querySelectorAll<HTMLElement>('input,.record')]
    e.preventDefault()
    stops[stops.indexOf(document.activeElement as HTMLElement) + (e.key === 'ArrowDown' ? 1 : -1)]?.focus()
  }}>
    <div class="toolbar"><strong>{t.history}</strong>
      <button title={t.dismiss} aria-label={t.dismiss} onClick={e => e.currentTarget.closest('dialog')?.close()}><Icon name="close"/></button></div>
    <label><Icon name="search"/><input aria-label={t.searchSessions} placeholder={t.searchSessions}
      value={query} onInput={e => search(e.currentTarget.value)}/></label>
    <div class="session-list">
      {!groups.length && <small class="empty" role="status">{!entries ? t.loading : entries.length ? t.noResults : t.noHistory}</small>}
      {groups.map(({ name, items }) => <section key={name} aria-label={t.when[name]}>
        <small aria-hidden="true">{t.when[name]}</small>
        {items.map(({ entry: { id, title, open }, date }) => <button key={id} class="record" title={title} onClick={() => load(id)}>
          <span>{title}</span>{open && <b class="chip">{t.openSession}</b>}
          {date && <time dateTime={date.toISOString()} title={date.toLocaleString('en')}>{time(date, name)}</time>}
        </button>)}
      </section>)}
    </div>
  </dialog>
}
