import { l10n, window, workspace, type WebviewView } from 'vscode'
import type { Conversation, Segment } from './conversation'

/** Tells the user about agents that wait or have finished while the chat is out of sight. */
export class Attention {
  private count = 0
  constructor(private readonly show: (c: Conversation, part: Segment) => void) {}

  looking(view: Pick<WebviewView, 'visible'> | undefined, visible: boolean) {
    return visible && !!view?.visible && window.state.focused
  }

  /** The number on the view icon: agents that wait for an answer, and conversations with unread results. */
  badge(view: WebviewView, entries: Conversation[], looking: (c: Conversation) => boolean) {
    const waiting = entries.filter(c => !looking(c)).flatMap(c => c.all).filter(part => part.session.status === 'permission').length
    const unread = entries.filter(c => c.unread).length
    if (waiting + unread === this.count) return
    this.count = waiting + unread
    view.badge = this.count ? { value: this.count, tooltip: [waiting && l10n.t('{0} waiting for you', waiting), unread && l10n.t('{0} finished', unread)]
      .filter(Boolean).join(' · ') } : undefined
  }

  /** A new view starts without a badge. */
  forget() { this.count = 0 }

  notify(c: Conversation, part: Segment, message: string) {
    if (!workspace.getConfiguration('agentAccounts.chat').get('notifications', true)) return
    const show = l10n.t('Show')
    // VS Code turns Markdown links in messages into links, also ones that run commands. Names and titles come from agents.
    void window.showInformationMessage(message.replaceAll('](', '] ('), show).then(choice => { if (choice === show) this.show(c, part) })
  }
}
