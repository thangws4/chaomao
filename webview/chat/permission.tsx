import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { providerNames } from '../../src/core/types'
import type { Tab } from '../../src/chat/protocol'
import { format, Icon, send, t } from './common'
import { takeFocus, type Item } from './reader'
import { source, type Conversation } from './state'
import { Changes } from './work'

// These names only repeat what the kind already says.
const plainName = /^(?:yes|no|(?:always[ _-])?(?:allow|deny|reject)(?:[ _-](?:once|always))?)$/i

/** Asks whether the agent may do something. A plan has its own text in an editor tab. */
export function Permission({ item, tool, current, session, waiting }: {
  item?: Item<'permission'>; tool?: Item<'tool'>; current: Tab; session: Conversation; waiting: number
}) {
  const card = useRef<HTMLDivElement>(null)
  const inside = useRef(false)
  const shownAt = useRef(0)
  const [, update] = useState(0)
  useLayoutEffect(() => {
    if (item) { shownAt.current = performance.now(); takeFocus(card.current!) }
    else if (waiting < 0 && inside.current && document.activeElement === document.body) document.querySelector('textarea')?.focus()
    if (!item) inside.current = false
  }, [item?.id])
  if (!item) return null
  const at = source(item, current.id)
  const key = at.tab + ':' + at.id
  const text = session.notes.get(key) ?? ''
  const write = (value: string) => { session.notes.set(key, value); shownAt.current = 0; update(n => n + 1) }
  const { command, about, plan, toolKind } = item
  const comments = plan === undefined ? [] : session.comments.get(key) ?? []
  // Comments can only be sent. Accepting the plan would discard them.
  const options = comments.length ? [] : item.options
  const agent = providerNames[current.header.provider]
  const choose = (option: number) => { if (options[option] && !(item.reviewing && options[option].kind === 'allow_always')) send({ type: 'permission', ...at, option }) }
  const canRedirect = item.options.some(o => o.kind === 'reject_once')
  const redirect = () => { if (text.trim() || comments.length) send({ type: 'redirect', ...at, text }) }
  const question = comments.length ? format(comments.length === 1 ? t.sendComment : t.sendComments, comments.length) :
    plan !== undefined ? t.acceptPlan : t.ask_[toolKind ?? 'other'] ?? t.ask_.other
  return <div class={'request permission' + (plan === undefined ? '' : ' plan-request')} ref={card} role="group" tabIndex={-1}
    aria-label={question + ' · ' + (plan ?? command ?? item.title)}
    onFocusIn={() => { inside.current = true }}
    onFocusOut={e => { if (e.relatedTarget && !card.current?.contains(e.relatedTarget as Node)) inside.current = false }}
    onKeyDown={e => {
      if (e.repeat || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || e.isComposing || e.target instanceof HTMLInputElement) return
      // The card took the focus on its own, so the user may still be typing something else.
      if (e.key.length === 1 && performance.now() - shownAt.current < 700) {
        shownAt.current = performance.now()
        return e.preventDefault()
      }
      if (/^[1-9]$/.test(e.key)) {
        e.preventDefault()
        const index = Number(e.key) - 1
        if (index === options.length) card.current?.querySelector<HTMLElement>('.instead input')?.focus()
        // One key must not turn on a mode that stops asking. It selects the answer, and Enter confirms it.
        else if (plan !== undefined && options[index]?.kind === 'allow_always') card.current?.querySelectorAll<HTMLElement>('.options > button')[index].focus()
        else choose(index)
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const stops = [...card.current!.querySelectorAll<HTMLElement>('.options button, .instead input')]
        const at = stops.indexOf(document.activeElement as HTMLElement)
        e.preventDefault()
        stops[Math.max(0, Math.min(stops.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus()
      }
    }}>
    <div class="toolbar"><strong>{question}</strong>
      <small class="waiting">{waiting > 0 ? format(t.waiting, waiting) : current.label}</small></div>
    <div class={'request-body' + (tool?.diffs?.length ? ' changes' : '')} tabIndex={0}>
      {plan !== undefined ? <>
        <button class="open-plan" onClick={() => send({ type: 'openPlan', ...at })}><Icon name="book"/><span>{plan}</span><small>{t.openPlan}</small></button>
        {comments.length ? <ul class="comments">{comments.map(c => <li key={c.id}><div><q>{c.quote}</q><span>{c.text}</span></div>
          <button title={t.removeComment} aria-label={t.removeComment} onClick={() => send({ type: 'uncomment', ...at, comment: c.id })}><Icon name="close"/></button></li>)}</ul>
          : <small>{t.commentHint}</small>}
      </> : <>
        {about && <div class="about">{about}</div>}
        {command !== undefined ? <pre class="command">{command}</pre> : item.title !== about && <div class="plain">{item.title}</div>}
        {tool?.diffs?.map((diff, index) => <Changes key={diff.diffId} copy {...{ diff, ...source(tool, current.id), index }}/>)}
      </>}
      {current.readOnly && <small>{t.codexWarning}</small>}
      {item.reviewing ? <small role="status">{t.reviewing}</small> :
        !!tool?.diffs?.length && item.options.some(o => o.kind === 'allow_once') &&
          <button class="review" onClick={() => send({ type: 'review', ...at })}><Icon name="edit"/>{t.review}</button>}
    </div>
    <div class="options">{options.map(({ kind, name }, option) => {
      const detail = plan === undefined && !plainName.test(name.trim()) ? name : kind === 'allow_always' && plan === undefined ? t.lasting : ''
      return <button key={option} title={name} class={option ? '' : 'first'} data-kind={kind} disabled={item.reviewing && kind === 'allow_always'} aria-keyshortcuts={option < 9 ? String(option + 1) : undefined}
        onClick={() => choose(option)}>
        <kbd>{option + 1}</kbd><span>{plan === undefined ? t[kind] : name}{detail && <small>{detail}</small>}</span>
      </button>
    })}
    {canRedirect && <form class="instead" onSubmit={e => { e.preventDefault(); redirect() }}>
      <kbd>{options.length + 1}</kbd>
      <input type="text" maxLength={8000} value={text} aria-label={format(t.instead, agent)}
        placeholder={comments.length ? t.commentNote : format(t.instead, agent)} onInput={e => write(e.currentTarget.value)}
        onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); card.current?.focus() } }}/>
      {(!!text.trim() || !!comments.length) && <button type="submit" class="primary" title={t.send} aria-label={t.send}><Icon name="arrow-up"/></button>}
    </form>}</div>
  </div>
}
