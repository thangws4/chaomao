import { useRef, useState } from 'preact/hooks'
import { statusOf, type AccountView, type ProviderView } from '../../src/ui/protocol'
import type { Props } from '../App'
import { relativeAge } from '../format'
import { move } from '../state'
import { Button, Icon } from './Button'
import { UsageBar } from './UsageBar'

export function AccountRow(props: Props & { provider: ProviderView, account: AccountView }) {
  const { state, strings: t, account: a, provider: p, send, now } = props
  const [expanded, expand] = useState(false)
  const row = useRef<HTMLElement>(null)
  const usage = state.usage[a.id]
  const status = statusOf(a, p, usage)
  const plan = usage?.plan ?? a.plan
  const credits = usage?.credits
  const age = usage && now - usage.fetchedAt
  const open = (newTab: boolean) => send({ type: 'openTerminal', accountId: a.id, newTab })
  const chat = state.defaultOpenMode === 'chat'
  const command = (type: 'openChat' | 'login' | 'rename' | 'revealHome' | 'remove' | 'activate' | 'refresh') =>
    send({ type, accountId: a.id })
  const reorder = (delta: number) => {
    if (state.sort !== 'manual') return
    const ids = move(state.accounts, a, delta)
    if (ids) {
      send({ type: 'reorder', ids })
      row.current?.querySelector('button')?.focus()
    }
  }
  const warning = !a.isSystemDefault && p.warning
  const description = warning || (status ? t.statuses[status] : t.pending)
  const indicator = a.loading ? t.statuses.loading : description
  const auxiliary = (status === 'error' || status === 'unavailable') && !warning && usage?.message
  const count = a.terminals + ' ' + t.terminals
  return <article ref={row} role="listitem" aria-label={a.label} aria-busy={a.loading}
    onBlur={e => { if (!row.current?.contains(e.relatedTarget as Node | null)) expand(false) }}
    onKeyDown={e => {
      if (e.key === 'Escape' && expanded) {
        expand(false)
        row.current?.querySelector<HTMLButtonElement>('button[aria-expanded]')?.focus()
      }
      if (e.altKey && ['ArrowUp', 'ArrowDown'].includes(e.key) && state.sort === 'manual') {
        e.preventDefault()
        reorder(e.key === 'ArrowUp' ? -1 : 1)
      }
    }}>
    <div class="line">
      <button class="name" title={a.label} aria-label={(chat ? t.chat : t.open) + ' · ' + a.label}
        aria-keyshortcuts={state.sort === 'manual' ? 'Alt+ArrowUp Alt+ArrowDown' : undefined}
        onClick={e => chat && !e.shiftKey ? command('openChat') : open(e.shiftKey)}>
        <span class={'logo ' + p.id} aria-hidden="true"/><strong>{a.label}</strong>
      </button>
      {a.running && <span class="dot running" role="img" title={t.running} aria-label={t.running}/>}
      <Button label={t.chat} icon="comment-discussion" run={() => command('openChat')}/>
      <Button label={t.open} icon="play" run={open}/>
      <Button label={t.refresh} icon="refresh" run={() => command('refresh')}/>
      <Button label={t.more} icon="ellipsis" expanded={expanded} run={() => expand(!expanded)}/>
    </div>
    {expanded && <div class="actions" role="group" aria-label={t.more} onClick={() => expand(false)}>
      <button onClick={() => command('rename')}><Icon name="edit"/>{t.rename}</button>
      <button onClick={() => command('login')}><Icon name="sign-in"/>{t.loginAgain}</button>
      {p.shared && <button onClick={() => command('activate')}><Icon name="check"/>{t.activate}</button>}
      {!a.isSystemDefault && <button onClick={() => command('revealHome')}><Icon name="folder"/>{t.revealHome}</button>}
      <button onClick={() => open(true)}><Icon name="new-file"/>{t.newTab}</button>
      {state.sort === 'manual' && [-1, 1].map(d => move(state.accounts, a, d) &&
        <button key={d} onClick={() => reorder(d)}><Icon name={d === -1 ? 'arrow-up' : 'arrow-down'}/>
          {d === -1 ? t.up : t.down}<kbd>Alt+{d === -1 ? '↑' : '↓'}</kbd></button>)}
      <button class="remove" onClick={() => command('remove')}><Icon name="trash"/>{t.remove}</button>
    </div>}
    <div class="meta">
      <span class={'dot ' + (a.loading ? 'loading' : status)} role="img" title={indicator} aria-label={indicator}/>
      {a.email && <span class="email" title={a.email}>{a.email}</span>}
      {plan && <span class="plan">{plan}</span>}
      <span class="terminals" title={count} aria-label={count}><Icon name="terminal"/>{a.terminals}</span>
    </div>
    {status !== 'ok' && <p class="status" role={status && status !== 'loading' ? 'status' : undefined}>{auxiliary || description}{' '}
      {status === 'not_signed_in' && <button class="link" onClick={() => command('login')}>{t.login}</button>}
      {(warning || status === 'not_eligible' || status === 'cli_missing') &&
        <button class="link" onClick={() => send({ type: 'guide' })}>{t.guide}</button>}
    </p>}
    {usage?.windows.filter(w => !w.resetsAt || w.resetsAt > now).map(w => <UsageBar key={w.key} limit={w} {...props}/>)}
    {(credits?.unlimited || credits?.balance) && <p>{t.credits} · {credits.unlimited ? t.unlimited : credits.balance}</p>}
    {age > state.intervalMs && <small class="stale">{t.updated} {relativeAge(age, t.relativeLanguage)}</small>}
  </article>
}
