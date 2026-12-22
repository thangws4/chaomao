import { useLayoutEffect, useRef } from 'preact/hooks'
import type { Tab } from '../../src/chat/protocol'
import { Icon, send, t } from './common'
import { Glyph } from './glyph'
import type { Item } from './reader'
import { reveal, source, type Conversation } from './state'

export const bookmarked = (session: Conversation) => session.items.filter((i): i is Item<'assistant'> => i.kind === 'assistant' && !!i.bookmark)

/** The marked responses of the conversation. */
export function Bookmarks({ current, session, redraw }: { current: Tab; session: Conversation; redraw: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => { dialog.current?.showModal(); dialog.current?.focus() }, [])
  const items = bookmarked(session)
  const close = () => { session.panel = undefined; redraw() }
  return <dialog ref={dialog} class="routing bookmark-list" closedby="any" tabIndex={-1} onClose={close} aria-labelledby="bookmarks-title">
    <div class="toolbar"><strong id="bookmarks-title">{t.bookmarks}</strong>
      <button class="dismiss" aria-label={t.dismiss} onClick={close}><Icon name="close"/></button></div>
    {!items.length && <small>{t.noBookmarks}</small>}
    <ul>{items.map(item => <li key={item.id}>
      <button class="bookmark-go" title={t.goToResponse} onClick={() => {
        // A closed dialog returns the focus to its button, so move on afterwards.
        dialog.current?.close()
        reveal(session, item.id, 'item-' + item.id)
        close()
      }}><span>{item.markdown.replace(/^[#>\s]+|[*`]/gm, '').trim().slice(0, 300)}</span></button>
      <button title={t.removeBookmark} aria-label={t.removeBookmark} onClick={() => send({ type: 'bookmark', ...source(item, current.id), on: false })}><Glyph name="bookmark"/></button>
    </li>)}</ul>
  </dialog>
}
