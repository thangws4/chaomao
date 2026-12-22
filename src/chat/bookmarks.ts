import { createHash } from 'node:crypto'
import type { Memento } from 'vscode'
import type { Account } from '../core/types'
import type { Session } from './session'
import { owner } from './tabs'

const storage = 'agentAccounts.chat.bookmarks'
const maxSessions = 200, maxMarks = 200
type Saved = Record<string, { at: number; marks: string[] } | undefined>

const plain = (text: string) => text.replace(/\s+/g, ' ').trim()

/** Remembers which responses the user marked. Only a hash of each response is stored, so the conversation stays with the CLI. */
export class Bookmarks {
  constructor(private readonly state: Memento) {}

  private get saved() { return this.state.get<Saved>(storage) ?? {} }

  private key(account: Account, session: Session) {
    return session.sessionId && owner(account) + ':' + createHash('sha256').update(session.sessionId).digest('hex').slice(0, 32)
  }

  /** The CLI gives no lasting ID to a response, so use its text and how often that text came before. */
  private mark(session: Session, index: number) {
    const item = session.model.items[index]
    if (item?.kind !== 'assistant' || item.streaming || !item.markdown.trim()) return
    const text = plain(item.markdown)
    const before = session.model.items.slice(0, index).filter(other => other.kind === 'assistant' && plain(other.markdown) === text).length
    return createHash('sha256').update(before + '\n' + text).digest('hex').slice(0, 32)
  }

  /** Shows a saved mark again after the CLI has replayed the response. */
  restore(account: Account, session: Session, index: number) {
    const item = session.model.items[index]
    if (item?.kind !== 'assistant' || item.streaming || item.bookmark) return
    const key = this.key(account, session)
    const marks = key ? this.saved[key]?.marks : undefined
    const mark = marks?.length && this.mark(session, index)
    if (mark && marks.includes(mark)) session.model.put({ ...item, bookmark: true })
  }

  set(account: Account, session: Session, index: number, on: boolean) {
    const item = session.model.items[index], key = this.key(account, session), mark = this.mark(session, index)
    if (item?.kind !== 'assistant' || !key || !mark) return
    const { [key]: entry, ...others } = this.saved
    const marks = [...(entry?.marks.filter(other => other !== mark) ?? []), ...(on ? [mark] : [])].slice(-maxMarks)
    const recent = Object.entries(others).sort(([, a], [, b]) => (b?.at ?? 0) - (a?.at ?? 0)).slice(0, maxSessions - 1)
    void this.state.update(storage, Object.fromEntries([...recent, ...(marks.length ? [[key, { at: Date.now(), marks }]] : [])]))
    session.model.put({ ...item, bookmark: on || undefined })
  }

  forget(account: Account) {
    const id = owner(account) + ':'
    const kept = Object.entries(this.saved).filter(([key]) => !key.startsWith(id))
    if (kept.length !== Object.keys(this.saved).length) void this.state.update(storage, Object.fromEntries(kept))
  }
}
