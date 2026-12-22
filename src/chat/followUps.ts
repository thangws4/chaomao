import { l10n } from 'vscode'
import type { Conversation, Job, Segment } from './conversation'
import type { Limits } from './limits'
import { results } from './results'

/** Automatic turns allowed after one message of the user, so that agents cannot keep each other busy. */
const wakeLimit = 5
const settle = 2000, siblings = 60_000
/** Usage services are not exact to the second. */
const margin = 60_000, retry = 30_000

interface Host {
  valid(c: Conversation, part: Segment): boolean
  /** The session can take a prompt now. */
  free(c: Conversation, part: Segment): boolean
  changed(): void
  /** Results wait until the user goes on. */
  stalled(c: Conversation, part: Segment, message: string): void
}

/** Turns that start without the user: finished tasks go back to the main agent, and a chat continues after a limit. */
export class FollowUps {
  constructor(private readonly host: Host, private readonly limits: Limits) {}

  /** The user took over, or the conversation is gone. */
  reset(c: Conversation) {
    c.wakes = 0
    this.stop(c)
  }

  close(c: Conversation) {
    this.stop(c)
    clearTimeout(c.delivery)
    c.results = []
    c.delivered = []
  }

  /** The same conversation goes on in another session. */
  moved(c: Conversation) {
    const at = c.resume?.at
    this.stop(c)
    if (at && c.current) this.arm(c, c.current, at)
    this.deliver(c)
  }

  finished(c: Conversation, job: Job) {
    if (c.report && !job.read && job.parent && job.parent === c.current?.id) c.results.push(job)
    this.deliver(c)
  }

  /** The turn of the main agent has ended. */
  ended(c: Conversation, limited: boolean) {
    if (limited && c.delivered.length) {
      c.results = [...c.delivered, ...c.results]
      c.wakes--
    }
    c.delivered = []
    this.deliver(c)
  }

  private stall(c: Conversation, part: Segment) {
    const message = l10n.t('Task results are waiting. Send a message to continue.')
    if (c.warning === message) return
    c.warning = message
    this.host.stalled(c, part, message)
  }

  /** Sends finished tasks in one message. Every change that can free the session calls this again. */
  deliver(c: Conversation, wait = settle) {
    clearTimeout(c.delivery)
    c.results = c.results.filter(job => c.jobs.includes(job) && job.parent === c.current?.id)
    if (!c.results.length) return
    c.delivery = setTimeout(() => {
      const part = c.current
      if (!part || !c.results.length || !this.host.free(c, part)) return
      if (this.limits.limited(part.account.id)) return this.deliver(c, retry)
      if (part.session.turnFailed || c.wakes >= wakeLimit) return this.stall(c, part)
      // A task that waits for the user must not hold back the others.
      const busy = c.jobs.some(job => job.live && job.parent === part.id && job.session.status !== 'permission')
      if (busy && Date.now() - (c.results[0].endedAt ?? 0) < siblings) return this.deliver(c, settle)
      const jobs = c.results
      if (part.session.send(results(jobs), undefined, l10n.t('Results of {0}', jobs.map(job => '"' + job.title + '"').join(', ')))) {
        c.wakes++
        c.delivered = jobs
        c.results = []
        if (c.warning === l10n.t('Task results are waiting. Send a message to continue.')) c.warning = undefined
      }
    }, wait)
  }

  /** Continues the conversation once the limit of its account has reset. */
  schedule(c: Conversation, on: boolean) {
    this.stop(c)
    const part = c.current
    const at = on && part && this.limits.limited(part.account.id)?.until
    if (at) this.arm(c, part, at + margin)
    this.host.changed()
  }

  private arm(c: Conversation, part: Segment, at: number, wait = at - Date.now()) {
    c.resume = { at, timer: setTimeout(() => {
      c.resume = undefined
      const next = this.limits.limited(part.account.id)?.until ?? this.limits.room(part.account.id).freeAt
      if (!this.host.valid(c, part) || c.current !== part || c.archived || part.session.status === 'failed') return this.host.changed()
      if (next && next > Date.now()) this.arm(c, part, next + margin)
      else if (this.host.free(c, part)) part.session.send(l10n.t('Continue where you left off. The usage limit has reset.'))
      // Another task or a setting change blocks the session for now.
      else this.arm(c, part, at, retry)
      this.host.changed()
    }, Math.min(Math.max(0, wait), 2 ** 31 - 1)) }
  }

  private stop(c: Conversation) {
    clearTimeout(c.resume?.timer)
    c.resume = undefined
  }
}
