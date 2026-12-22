import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import type { Tab } from '../../src/chat/protocol'
import type { Answer } from '../../src/chat/validation'
import { format, Icon, send, t } from './common'
import { takeFocus, type Item } from './reader'
import { source, type Conversation } from './state'

const filled = (answer: Answer) => typeof answer === 'string' ? !!answer.trim() : answer !== null && !(Array.isArray(answer) && !answer.length)

function Field({ field, note, name, value, change }: {
  field: Item<'question'>['fields'][number]; note: boolean; name: string; value: Answer; change: (value: Answer) => void
}) {
  const { type, title, description, options = [] } = field
  if (type === 'text' || type === 'number') {
    const input = <input type="text" inputMode={type === 'number' ? 'decimal' : undefined} maxLength={8000} value={typeof value === 'string' ? value : ''}
      aria-label={note ? title : undefined} placeholder={note ? description ?? title : undefined} onInput={e => change(e.currentTarget.value)}/>
    return note ? input : <label class="field"><b>{title}</b>{description && <small>{description}</small>}{input}</label>
  }
  const choices = type === 'boolean' ? [{ label: t.yes }, { label: t.no }] : options
  return <fieldset class="field"><legend>{title}</legend>{description && <small>{description}</small>}
    {choices.map((option, i) => {
      const picked = type === 'boolean' ? value === (i === 0) : Array.isArray(value) ? value.includes(i) : value === i
      return <label key={i}><input type={type === 'many' ? 'checkbox' : 'radio'} name={name} checked={picked}
        onClick={() => { if (type !== 'many' && picked) change(null) }} onChange={() => change(
        type === 'boolean' ? i === 0 : type === 'one' ? i : Array.isArray(value) ? picked ? value.filter(n => n !== i) : [...value, i] : [i])}/>
        <span>{option.label}{'description' in option && option.description && <small>{option.description}</small>}</span></label>
    })}
  </fieldset>
}

/** A form that the agent, or an MCP server behind it, asks the user to fill in. */
export function Question({ item, current, session, waiting }: { item: Item<'question'>; current: Tab; session: Conversation; waiting: number }) {
  const card = useRef<HTMLFormElement>(null)
  const { tab, id } = source(item, current.id)
  // A tab switch removes the card, so the answers live with the conversation.
  const key = tab + ':' + id
  const [answers, setAnswers] = useState<Answer[]>(() => session.answers.get(key) ?? item.fields.map(() => null))
  const change = (values: Answer[]) => { session.answers.set(key, values); setAnswers(values) }
  useLayoutEffect(() => {
    const node = card.current!
    takeFocus(node)
    return () => {
      // The next card takes the focus itself.
      if (node.contains(document.activeElement)) setTimeout(() => {
        if (document.activeElement === document.body) document.querySelector('textarea')?.focus()
      })
    }
  }, [])
  const { fields } = item
  const ready = fields.every((field, i) => filled(answers[i]) ? field.type !== 'number' ||
    (field.integer ? Number.isSafeInteger : Number.isFinite)(Number(answers[i])) : !field.required) && (!fields.length || answers.some(filled))
  const reply = (values?: Answer[]) => send({ type: 'answer', tab, id, ...(values && { answers: values }) })
  return <form class="request question-card" ref={card} tabIndex={-1} aria-label={t.question + ' · ' + item.message}
    onSubmit={e => { e.preventDefault(); if (ready) reply(answers) }}>
    <div class="toolbar"><Icon name="question"/><strong>{t.question} · {current.label}</strong>
      {waiting > 0 && <small class="waiting">{format(t.waiting, waiting)}</small>}</div>
    <div class="request-body">
      <div class="plain">{item.message}</div>
      {item.external && fields.some(f => f.type === 'text') && <small>{t.externalForm}</small>}
      {fields.map((field, i) => <Field key={i} name={'q' + item.id + '-' + i} field={field} value={answers[i]}
        note={field.type === 'text' && !field.required && i > 0 && !!fields[i - 1].options}
        change={value => change(answers.map((old, n) => n === i ? value : old))}/>)}
    </div>
    <div class="options"><button type="button" class="skip-question" onClick={() => reply()}>{t.skipQuestion}</button>
      <button type="submit" class="primary" disabled={!ready}>{t.answer}</button></div>
  </form>
}
