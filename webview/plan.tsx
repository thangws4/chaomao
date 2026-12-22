import { render } from 'preact'
import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import type { HostMessage } from '../src/chat/protocol'
import { maxComments } from '../src/chat/ui/protocol'
import { Icon, localize, send, t } from './chat/common'
import { Markdown } from './chat/markdown'
import '@vscode/codicons/dist/codicon.css'
import './chat.css'
import './plan.css'

type Plan = Extract<HostMessage, { type: 'plan' }>
let plan: Plan | undefined
/** Where each comment belongs. The plan never changes while its tab is open. */
const ranges = new Map<string, Range>()
/** A comment that the host has not confirmed yet. */
let added: { range: Range; quote: string; text: string } | undefined

function highlight(selected?: Range) {
  CSS.highlights.set('plan-comments', new Highlight(...ranges.values()))
  CSS.highlights.set('plan-selection', new Highlight(...(selected ? [selected] : [])))
}

function Page({ tab, id, text, open, comments }: Plan) {
  const page = useRef<HTMLElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const [draft, edit] = useState<{ range: Range; quote: string; x: number; y: number }>()
  const [note, write] = useState('')
  const close = () => { edit(undefined); write('') }
  useLayoutEffect(() => { highlight(draft?.range); if (draft) input.current?.focus({ preventScroll: true }) }, [draft])
  useLayoutEffect(() => { if (!open) close() }, [open])
  const pick = () => {
    const selection = getSelection()
    if (!open || comments.length >= maxComments || !selection?.rangeCount || selection.isCollapsed) return
    const range = selection.getRangeAt(0).cloneRange()
    const quote = selection.toString().trim()
    const node = page.current!
    if (!quote || !node.querySelector('.markdown')?.contains(range.commonAncestorContainer)) return
    const box = range.getBoundingClientRect(), frame = node.getBoundingClientRect()
    const width = Math.min(340, frame.width - 24)
    edit({ range, quote: quote.slice(0, 4000), x: Math.max(12, Math.min(box.left - frame.left, frame.width - width - 12)), y: box.bottom - frame.top + node.scrollTop + 6 })
  }
  const add = () => {
    if (!draft || !note.trim()) return
    added = { range: draft.range, quote: draft.quote, text: note.trim() }
    send({ type: 'comment', tab, id, quote: added.quote, text: added.text })
    getSelection()?.removeAllRanges()
    close()
  }
  return <>
    <header class="plan-banner" role="status"><strong>{open ? t.planReady : t.planAnswered}</strong>
      {open && <span>{comments.length ? t.planSend : t.planSelect}</span>}</header>
    <main ref={page} onMouseUp={e => { if (!(e.target as Element).closest('.comment-box')) setTimeout(pick) }}
      onKeyUp={e => { if (e.shiftKey && !(e.target as Element).closest('.comment-box')) pick() }}>
      <Markdown key={tab + id} tab={tab} text={text} streaming={false}/>
      {!!comments.length && <section class="plan-comments"><h2>{t.planComments}</h2><ul class="comments">{comments.map(c => <li key={c.id}><div><q>{c.quote}</q><span>{c.text}</span></div>
        {open && <button title={t.removeComment} aria-label={t.removeComment} onClick={() => send({ type: 'uncomment', tab, id, comment: c.id })}><Icon name="close"/></button>}</li>)}</ul></section>}
      {draft && <form class="comment-box" style={{ left: draft.x, top: draft.y }} onSubmit={e => { e.preventDefault(); add() }}
        onKeyDown={e => {
          if (e.key === 'Escape') { e.preventDefault(); close() }
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.isComposing) { e.preventDefault(); add() }
        }}>
        <q>{draft.quote}</q>
        <textarea ref={input} rows={3} maxLength={4000} value={note} aria-label={t.addComment} placeholder={t.commentPlaceholder} onInput={e => write(e.currentTarget.value)}/>
        <div class="toolbar"><button type="button" onClick={close}>{t.plugins.cancel}</button><button type="submit" class="primary" disabled={!note.trim()}>{t.addComment}</button></div>
      </form>}
    </main>
  </>
}

window.addEventListener('message', ({ data }: MessageEvent<HostMessage>) => {
  if (data?.type !== 'plan') return
  localize(data.strings)
  if (plan?.tab !== data.tab || plan.id !== data.id) { ranges.clear(); added = undefined }
  plan = data
  const ids = new Set(data.comments.map(c => c.id))
  for (const id of ranges.keys()) if (!ids.has(id)) ranges.delete(id)
  const fresh = added && data.comments.find(c => !ranges.has(c.id) && c.quote === added?.quote && c.text === added.text)
  if (fresh && added) { ranges.set(fresh.id, added.range); added = undefined }
  render(<Page key={data.tab + ':' + data.id} {...data}/>, document.body)
  highlight()
})
send({ type: 'ready' })
