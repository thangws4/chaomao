import { window, StatusBarAlignment, type Disposable } from 'vscode'
import { providerNames, type UsageSnapshot } from '../core/types'
import { percent, countdown, windowLabel, detail, resetLabel } from '../../webview/format'
import type { StateMessage } from './protocol'
import { byQuota, closest } from './quota'
import { sidebarStrings } from './strings'

export function statusBar(state: () => StateMessage, active: () => string | undefined): Disposable & { update(): void } {
  const item = window.createStatusBarItem(StatusBarAlignment.Left, 20)
  const text = sidebarStrings()
  item.name = 'Agent Accounts'
  item.command = 'agentAccounts.sidebar.focus'
  const hasData = (s?: UsageSnapshot) => s?.windows.some(w =>
    !w.disabled && (w.usedPercent !== undefined || w.remainingAmount !== undefined))
  function update() {
    const { accounts, usage, now } = state()
    const id = active()
    const visible = accounts.filter(a => hasData(usage[a.id]))
    const account = visible.find(a => a.id === id) ?? byQuota(visible, usage)[0]
    if (!account) return item.hide()
    const s = usage[account.id]
    const w = closest(s) ?? s.windows.find(w => !w.disabled && w.remainingAmount !== undefined)!
    const remaining = w.resetsAt && w.resetsAt > now ? ' · ' + countdown(w.resetsAt - now, text) : ''
    const label = account.label.replace(/\$\(|\S+@\S+/g, '').trim()
    const title = [providerNames[account.provider], label].filter(Boolean).join('·')
    const amount = w.usedPercent === undefined ? detail(w, text) : percent(w.usedPercent)
    item.text = '$(pulse) ' + title + ' ' + amount + remaining
    item.tooltip = [title, ...(s.status === 'ok' ? [] : [text.statuses[s.status]]), ...s.windows.map(limit =>
      [windowLabel(limit, text.duration), detail(limit, text),
        limit.resetsAt && resetLabel(limit.resetsAt, now, text.relativeLanguage, text)].filter(Boolean).join(' · '))].join('\n')
    item.show()
  }
  const tick = setInterval(update, 30000)
  update()
  return { update, dispose() { clearInterval(tick); item.dispose() } }
}
