import { windowLabel } from './format'
import { render } from 'preact'
import type { AccountView, Action, SidebarStrings, StateMessage } from '../src/ui/protocol'
import '@vscode/codicons/dist/codicon.css'
import './styles.css'

declare function acquireVsCodeApi(): { postMessage(message: object): void }
const vscode = acquireVsCodeApi()
const root = document.getElementById('root')!
const empty = root.textContent

function Row({ account: a, strings }: { account: AccountView, strings: SidebarStrings }) {
  const { statuses } = strings
  const send = (type: Action) => vscode.postMessage({ type, accountId: a.id })
  const usage = a.usage
  const plan = usage?.plan ?? a.plan
  const credits = usage?.credits
  return <article>
    <header><strong>{a.provider} · {a.label}</strong>{plan && <small>{plan}</small>}</header>
    {a.email && <div>{a.email}</div>}
    <p role="status">{a.loading ? statuses.loading : usage ? usage.message || statuses[usage.status] : strings.pending}</p>
    {usage?.windows.map(w => {
      const label = windowLabel(w, strings.duration)
      const detail = w.disabled ? strings.disabled : w.usedPercent !== undefined ?
        Math.round(w.usedPercent) + '% ' + strings.used : w.remainingAmount !== undefined ?
          w.remainingAmount + ' ' + strings.remaining : statuses.unavailable
      return <section key={w.key} aria-disabled={w.disabled}>
        <div>{label} · {detail}</div>
        {!w.disabled && w.usedPercent !== undefined && <progress aria-label={label} value={w.usedPercent} max={100}/>}
        {!w.disabled && w.resetsAt && <small>{strings.reset} {new Date(w.resetsAt).toLocaleString('vi-VN')}</small>}
      </section>
    })}
    {(credits?.unlimited || credits?.balance) && <p>{strings.credits} · {credits.unlimited ? strings.unlimited : credits.balance}</p>}
    {usage?.fetchedAt && <small>{strings.updated} {new Date(usage.fetchedAt).toLocaleString('vi-VN')}</small>}
    <footer>
      <button onClick={() => send('openTerminal')}>{strings.open}{a.terminals ? ' (' + a.terminals + ')' : ''}</button>
      <button aria-label={strings.refresh} title={strings.refresh} onClick={() => send('refresh')}><i class="codicon codicon-refresh"/></button>
      {usage?.status === 'not_signed_in' && <button onClick={() => send('login')}>{strings.login}</button>}
      <button aria-label={strings.remove} title={strings.remove} onClick={() => send('remove')}><i class="codicon codicon-trash"/></button>
    </footer>
  </article>
}

root.replaceChildren()
window.addEventListener('message', ({ data }: MessageEvent<StateMessage>) => {
  if (data?.type !== 'state') return
  render(<main>{data.accounts.length ? data.accounts.map(account =>
    <Row key={account.id} account={account} strings={data.strings}/>) :
    <p class="empty">{empty}</p>}</main>, root)
})
vscode.postMessage({ type: 'ready' })
