import { randomUUID } from 'node:crypto'
import { l10n } from 'vscode'
import { providerNames, type Account } from '../core/types'
import { canResume } from '../core/terminalManager'
import type { Session } from './session'
import { excerpt } from './preview'
import { display, projectHeader } from './patch'
import { owner, type Saved } from './tabs'
import type { AccountChoice, JobStatus, Tab } from './protocol'
import type { Proposal } from './validation'

export interface Segment {
  id: string
  account: Account
  session: Session
  closing?: Promise<void>
  load?: string
}
export interface Job extends Segment {
  title: string
  live: boolean
  /** The part of the conversation whose agent proposed this task. */
  parent?: string
  /** The main agent has read the result. */
  read?: boolean
  startedAt?: number
  endedAt?: number
  outcome?: Extract<JobStatus, 'completed' | 'interrupted' | 'cancelled' | 'failed' | 'quota'>
}

export function issue({ session }: Segment): AccountChoice['issue'] {
  if (session.quota) return 'quota'
  if (session.status === 'failed') return session.model.items.at(-1)?.kind === 'auth' ? 'auth' : 'failed'
}

function label({ account }: Pick<Segment, 'account'>) {
  return providerNames[account.provider] + ' · ' + display(account.label)
}

function projectSegment({ id, account, session }: Segment): Tab {
  return {
    id, label: label({ account }), status: session.status,
    header: projectHeader({ ...session.header, account: account.label, provider: account.provider }),
    readOnly: account.provider === 'codex', queued: session.hasQueuedPrompt,
    canResume: session.status === 'idle' && canResume(account.provider, session.sessionId)
  }
}

export class Conversation {
  segments: Segment[] = []
  jobs: Job[] = []
  readonly pending = new Map<string, Proposal>()
  /** Which part proposed a task. Tasks that the user created have none. */
  readonly authors = new Map<string, string>()
  switching?: Segment
  submitting = false
  /** The user asked for the browser. New sessions of this conversation get it too. */
  browser = false
  archived = false
  /** The current part could not be opened again. Its account can still try. */
  reopen = false
  viewing?: string
  warning?: string
  failedTarget?: { id: string; issue: AccountChoice['issue'] }
  /** Results of tasks go back to the main agent. */
  report = false
  results: Job[] = []
  /** Sent in the current turn. They wait again if the limit stops it. */
  delivered: Job[] = []
  delivery?: NodeJS.Timeout
  /** Turns that started without the user since their last message. */
  wakes = 0
  resume?: { at: number; timer: NodeJS.Timeout }
  unread = false

  constructor(readonly id: string, readonly cwd: string) {}

  get current() { return this.segments.at(-1) }
  get all(): Segment[] { return [...this.segments, ...this.jobs, ...(this.switching ? [this.switching] : [])] }
  get canSwitch() {
    const s = this.current?.session
    return !this.switching && !this.submitting && (this.archived || !s ||
      (['idle', 'failed'].includes(s.status) && !s.hasQueuedPrompt))
  }

  propose({ title, task, ...settings }: Proposal) {
    if (this.pending.size >= 8) return
    const id = randomUUID()
    this.pending.set(id, { ...settings, title: display(excerpt(title)), task: display(excerpt(task), [this.cwd]) })
    return id
  }

  records(): Saved[] {
    const record = (part: Segment, sessionId: string) => ({
      id: part.id, owner: owner(part.account), cwd: this.cwd, sessionId, group: this.id
    })
    return [
      ...this.segments.flatMap(p => {
        const id = p.load ?? p.session.sessionId
        const archived = this.archived || p !== this.current
        return id ? [{ ...record(p, id), archived, ...(!archived && !p.session.mayHaveHistory ? { empty: true } : {}) }] : []
      }),
      ...this.jobs.flatMap(j => {
        const sessionId = j.load ?? j.session.sessionId
        return sessionId ? [{ ...record(j, sessionId), worker: j.title, outcome: j.outcome ?? 'interrupted' }] : []
      })
    ]
  }

  private get title() {
    for (const { session } of this.segments) {
      const first = session.model.items.find(item => item.kind === 'user' && item.text.trim())
      if (first?.kind === 'user') return display(excerpt(first.text.trim().slice(0, 200)).split('\n')[0].slice(0, 80), [this.cwd])
    }
  }

  project(accounts: AccountChoice[], writing: boolean, state: Pick<Tab, 'catalogs' | 'issue' | 'near' | 'limitEnds'>): Tab {
    const entry = this.current ?? this.jobs[0]
    const tab = projectSegment(entry)
    const route = this.current?.id ?? this.id
    const queue = this.current?.session.queued
    return {
      ...tab, id: this.id, route, accounts, title: this.title, warning: this.warning, archived: this.archived,
      status: this.archived ? 'failed' : this.switching ? 'starting' : tab.status,
      canResume: !writing && !this.archived && this.canSwitch && tab.canResume, switching: !!this.switching,
      issue: state.issue, near: state.near, limitEnds: state.limitEnds, continueAt: this.resume?.at, report: this.report,
      queue: queue?.length ? queue.map(({ id, text }) => ({ id, text: display(text.slice(0, 300), [this.cwd]) })) : undefined,
      proposalTool: !this.archived && !entry.session.lifetime.signal.aborted && entry.session.proposalTool,
      segments: this.segments.map(p => ({ id: p.id, label: label(p), lazy: !!p.load })),
      proposals: [...this.pending].map(([id, value]) => ({ id, ...value })), catalogs: this.pending.size ? state.catalogs : undefined,
      jobs: this.jobs.map(job => ({
        id: job.id, title: job.title, status: job.outcome ?? job.session.status,
        branch: { ...projectSegment(job), worker: true, canResume: false }
      }))
    }
  }

  warnWriter() {
    this.warning = l10n.t('A session that can edit files is running. Wait for it to finish.')
  }
}
