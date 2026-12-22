import type { ProviderView } from '../../src/ui/protocol'
import { byQuota } from '../../src/ui/quota'
import type { Props } from '../App'
import { Icon } from './Button'
import { AccountRow } from './AccountRow'

export function ProviderGroup(props: Props & { provider: ProviderView }) {
  const { state, strings: t, provider: p, toggle, collapsed, send } = props
  const hidden = collapsed.includes(p.id)
  const group = state.accounts.filter(a => a.provider === p.id)
  const accounts = state.sort === 'manual' ? group : byQuota(group, state.usage)
  return <section class="provider">
    <h2><button type="button" aria-expanded={!hidden} onClick={() => toggle(p.id)}>
      <span class={'logo ' + p.id} aria-hidden="true"/><span class="provider-name">{p.name}</span>
      <span class="count">{group.length}</span>
      <Icon name={hidden ? 'chevron-right' : 'chevron-down'}/>
    </button></h2>
    {!hidden && <>
      {p.installed === false && <p class="note">{t.missing} <code>{p.cli}</code>{' '}
        <button class="link" onClick={() => send({ type: 'install', provider: p.id })}>{t.install} <Icon name="link-external"/></button></p>}
      {accounts.length > 0 && <div class="account-list" role="list" aria-label={p.name}>
        {accounts.map(a => <AccountRow key={a.id} {...props} account={a}/>)}
      </div>}
    </>}
  </section>
}
