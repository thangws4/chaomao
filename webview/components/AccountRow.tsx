import { useRef, useState } from 'preact/hooks'
import { statusOf, type AccountView, type ProviderView } from '../../src/ui/protocol'
import type { Props } from '../App'
import { relativeAge } from '../format'
import { Menu } from '../menu'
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
  const terminals = t.terminals + ': ' + a.terminals + (a.running ? ' · ' + t.running : '')
  const limits = usage?.windows.filter(w => !w.resetsAt || w.resetsAt > now)
  const showCredits = credits && (credits.unlimited || credits.balance !== undefined)
  return <article ref={row} role="listitem" aria-label={a.label} aria-busy={a.loading}
    onKeyDown={e => {
      if (e.altKey && ['ArrowUp', 'ArrowDown'].includes(e.key) && state.sort === 'manual') {
        e.preventDefault()
        reorder(e.key === 'ArrowUp' ? -1 : 1)
      }
    }}>
    <div class="line">
      <button type="button" class="name" title={a.label} aria-label={(chat ? t.chat : t.open) + ' · ' + a.label}
        aria-keyshortcuts={state.sort === 'manual' ? 'Alt+ArrowUp Alt+ArrowDown' : undefined}
        onClick={e => chat && !e.shiftKey ? command('openChat') : open(e.shiftKey)}>{a.label}</button>
      <div class="quick-actions">
        <Button label={t.chat} icon="comment-discussion" run={() => command('openChat')}/>
        <Button label={t.open} icon="play" run={open}/>
        <Button label={t.refresh} icon="refresh" run={() => command('refresh')}/>
        <div class="menu-anchor">
          <Button label={t.more} icon="ellipsis" expanded={expanded} run={() => expand(!expanded)}/>
          {expanded && <Menu class="actions" label={t.more} close={() => expand(false)}>
            <button onClick={() => command('rename')}><Icon name="edit"/>{t.rename}</button>
            <button onClick={() => command('login')}><Icon name="sign-in"/>{t.loginAgain}</button>
            {p.shared && <button onClick={() => command('activate')}><Icon name="check"/>{t.activate}</button>}
            {!a.isSystemDefault && <button onClick={() => command('revealHome')}><Icon name="folder"/>{t.revealHome}</button>}
            <hr/>
            <button onClick={() => open(true)}><Icon name="terminal"/>{t.newTab}</button>
            {state.sort === 'manual' && [-1, 1].map(d => move(state.accounts, a, d) &&
              <button key={d} onClick={() => reorder(d)}><Icon name={d === -1 ? 'arrow-up' : 'arrow-down'}/>
                {d === -1 ? t.up : t.down}<kbd>Alt+{d === -1 ? '↑' : '↓'}</kbd></button>)}
            <hr/>
            <button class="remove" onClick={() => command('remove')}><Icon name="trash"/>{t.remove}</button>
          </Menu>}
        </div>
      </div>
    </div>
    <div class="meta">
      <span class={'dot ' + (a.loading ? 'loading' : status ?? '')} role="img" title={indicator} aria-label={indicator}/>
      <div class="identity">
        {a.email && <span class="email" title={a.email}>{a.email}</span>}
        {plan && <span class="plan">{plan}</span>}
      </div>
      <span class="terminals" role="img" title={terminals} aria-label={terminals}>
        <Icon name="terminal"/>{a.terminals}{a.running && <span class="dot running"/>}
      </span>
    </div>
    {status !== 'ok' && <p class="status" role={status && status !== 'loading' ? 'status' : undefined}>{auxiliary || description}{' '}
      {status === 'not_signed_in' && <button class="link" onClick={() => command('login')}>{t.login}</button>}
      {(warning || status === 'not_eligible' || status === 'cli_missing') &&
        <button class="link" onClick={() => send({ type: 'guide' })}>{t.guide}</button>}
    </p>}
    {!!(limits?.length || showCredits) && <div class="quota">
      {!!limits?.length && <div class="limits">{limits.map(w => <UsageBar key={w.key} limit={w} {...props}/>)}</div>}
      {credits && showCredits && <div class="summary credits"><span>{t.credits}</span>
        <strong>{credits.unlimited ? t.unlimited : credits.balance}</strong></div>}
    </div>}
    {status === 'ok' && p.id === 'claude' && !limits?.length && <p class="status">{t.afterChat}</p>}
    {!!(limits?.length || showCredits) && age > state.intervalMs && <small class="stale">{t.updated} {relativeAge(age, t.relativeLanguage)}</small>}
  </article>
}
