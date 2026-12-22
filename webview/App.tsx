import type { ProviderId } from '../src/core/types'
import type { ClientMessage, SidebarStrings, StateMessage } from '../src/ui/protocol'
import type { Model } from './state'
import { Button, Icon } from './components/Button'
import { ProviderGroup } from './components/ProviderGroup'

export interface Props extends Model {
  state: StateMessage
  strings: SidebarStrings
  send(message: ClientMessage): void
  toggle(provider: ProviderId): void
}

export function App(props: Props) {
  const { state, strings: t, send } = props
  return <main>
    <header class="toolbar">
      <button type="button" class="sort" aria-label={t.sort + ' · ' + t[state.sort]} title={t.sort} onClick={() => send({ type: 'sort' })}>
        <Icon name="list-ordered"/>{t[state.sort]}<Icon name="chevron-down"/>
      </button>
      <Button icon="refresh" label={t.refreshAll} run={() => send({ type: 'refresh' })}/>
      <Button icon="add" label={t.add} run={() => send({ type: 'addAccount' })}/>
    </header>
    {!state.accounts.length && <div class="empty"><p>{t.empty}</p>
      <button class="primary" onClick={() => send({ type: 'addAccount' })}><Icon name="add"/>{t.add}</button>
    </div>}
    <div class="providers">
      {state.providers.map(p => <ProviderGroup key={p.id} {...props} provider={p}/>)}
    </div>
  </main>
}
