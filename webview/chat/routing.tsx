import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { providerNames } from '../../src/core/types'
import type { Choice, JobView, Tab } from '../../src/chat/protocol'
import { AgentMap, AgentWindow, jobStatus, liveJob } from './agents'
import { validTask } from '../../src/chat/validation'
import { excerpt } from '../../src/chat/preview'
import { clock, format, Icon, send, t } from './common'
import type { Conversation } from './state'
import { Request } from './tray'

type Props = { current: Tab; session: Conversation; redraw: () => void }

function Review({ current, proposal }: { current: Tab; proposal: NonNullable<Tab['proposals']>[number] }) {
  const [value, edit] = useState({ title: proposal.title, task: proposal.task })
  const [key, select] = useState(proposal.account ?? '')
  const [model, setModel] = useState(proposal.model ?? '')
  const [effort, setEffort] = useState(proposal.effort ?? '')
  const [write, consent] = useState(false)
  const account = current.accounts?.find(a => a.id === key)
  const read = account?.provider === 'codex'
  const tab = current.id
  const id = proposal.id
  const catalog = account && current.catalogs?.[account.provider]
  // The main agent can name a choice that this CLI has not reported yet.
  const options = (choices: Choice[] = [], value: string) => (value && !choices.some(c => c.id === value) ? [{ id: value, name: value }, ...choices] : choices)
    .map(c => <option value={c.id}>{c.name}</option>)
  const models = options(catalog?.models, model), efforts = options(catalog?.efforts, effort)
  return <section class="proposal">
    <input aria-label={t.title} placeholder={t.title} maxLength={80} value={value.title}
      onInput={e => edit({ ...value, title: e.currentTarget.value })}/>
    <textarea aria-label={t.description} placeholder={t.description} maxLength={8000} value={value.task}
      onInput={e => edit({ ...value, task: e.currentTarget.value })}/>
    <select aria-label={t.selectAccount} value={account?.id ?? ''} onChange={e => {
      const next = current.accounts?.find(a => a.id === e.currentTarget.value)
      if (next?.provider !== account?.provider) { setModel(''); setEffort('') }
      select(next?.id ?? '')
      consent(false)
    }}>
      <option value="">{t.selectAccount}</option>
      {current.accounts?.map(a => <option value={a.id}>{providerNames[a.provider]} · {a.name}{a.issue && ' · ' + t[a.issue]}</option>)}
    </select>
    {account && !!(models.length || efforts.length) && <div class="task-settings">
      {!!models.length && <select class="task-model" aria-label={t.model} value={model} onChange={e => setModel(e.currentTarget.value)}>
        <option value="">{t.defaultModel}</option>{models}</select>}
      {!!efforts.length && <select class="task-effort" aria-label={t.effort} value={effort} onChange={e => setEffort(e.currentTarget.value)}>
        <option value="">{t.defaultEffort}</option>{efforts}</select>}
    </div>}
    {proposal.account && <small>{t.chosen}</small>}
    {account && (read ? <small>{t.analysis}</small> :
      <label><input type="checkbox" checked={write} onChange={e => consent(e.currentTarget.checked)}/>{t.write}</label>)}
    <div class="toolbar">
      <button onClick={() => send({ type: 'rejectTask', tab, id })}>{t.reject}</button>
      <button class="primary approve" disabled={!validTask(value) || !account || (!read && !write) || current.switching}
        onClick={() => send({ type: 'runTask', tab, id, value, account: key, access: read ? 'read' : 'write',
          ...(model && { model }), ...(effort && { effort }) })}>
        <Icon name="play"/>{t.run}</button>
    </div>
  </section>
}

type Account = NonNullable<Tab['accounts']>[number]
// Accounts with room come first, then those whose usage is unknown.
const rank = ({ issue, left }: Account) => issue === 'quota' || left === 0 ? -2 : left ?? -1
function room({ current, issue, left, freeAt }: Account) {
  return [current && t.current, issue && t[issue], freeAt ? format(t.freeAt, clock(freeAt)) : issue !== 'quota' && left !== undefined && format(t.left, left)]
    .filter(Boolean).join(' · ')
}

export function Routing({ current, session, redraw }: Props) {
  const [query, search] = useState('')
  const [preview, edit] = useState(session.preview)
  const dialog = useRef<HTMLDialogElement>(null)
  const panel = session.panel
  const tab = current.id
  const close = () => { session.panel = session.agent = undefined; redraw() }
  const ready = ['idle', 'failed'].includes(current.status) && !current.queued && !session.pending
  const accounts = current.accounts?.filter(a => a.name.toLowerCase().includes(query.toLowerCase())) ?? []
  useLayoutEffect(() => {
    dialog.current?.showModal()
    if (panel === 'tasks') dialog.current?.focus()
  }, [])
  // A stray click must not discard text that the user edits here.
  const editing = panel === 'handoff' || (panel === 'tasks' && !!current.proposals?.length)
  // The event comes late, when another panel can already be open.
  return <dialog ref={dialog} class={'routing ' + panel} closedby={editing ? 'closerequest' : 'any'} tabIndex={-1} onClose={() => { if (session.panel === panel) close() }} aria-labelledby="routing-title">
    <div class="toolbar"><strong id="routing-title">{panel === 'accounts' ? t.primary :
      panel === 'tasks' ? t.agentMap : panel === 'handoff' ? t.transfer : t.menu}</strong>
      <button class="dismiss" aria-label={t.dismiss} onClick={close}><Icon name="close"/></button></div>
    {panel === 'accounts' && <>
      <small>{ready ? t.noTransfer : t.waitSwitch}</small>
      <input type="search" aria-label={t.search} placeholder={t.search} value={query} onInput={e => search(e.currentTarget.value)}/>
      {!accounts.length && <small>{t.noResults}</small>}
      {[...new Set(accounts.map(a => a.provider))].map(p => <section key={p}>
        <strong><i class={'brand ' + p}/>{providerNames[p]}</strong>
        {accounts.filter(a => a.provider === p).sort((a, b) => rank(b) - rank(a)).map(a =>
          <button key={a.id} class="record" disabled={a.current || !ready}
            onClick={() => { close(); send({ type: 'switch', tab, account: a.id }) }}>
            <bdi>{a.name}</bdi><small>{room(a)}</small>
          </button>)}
      </section>)}
    </>}
    {panel === 'handoff' && <>
      <strong>{current.label}</strong><small>{t.transferHelp}</small>
      {session.truncated && <small role="alert">{t.resultLimit}</small>}
      <div class="excerpts">{session.items.map(item => {
        const text = item.kind === 'user' ? item.text : item.kind === 'assistant' && !item.streaming ? item.markdown : ''
        if (!text) return null
        const next = [preview, excerpt(text)].filter(Boolean).join('\n\n')
        return <button disabled={next.length > 16000} onClick={() => edit(next)}>
          <Icon name="add"/><span>{item.kind === 'user' ? t.user : t.agent} · {text}</span></button>
      })}</div>
      <textarea aria-label={t.transfer} value={preview} maxLength={16000} onInput={e => edit(e.currentTarget.value)}/>
      <div class="toolbar">
        <button onClick={() => { session.handoff = ''; close() }}>{t.skip}</button>
        <button class="primary confirm" disabled={!preview.trim() || preview.length > 16000 || !!session.pending || current.status !== 'idle'}
          onClick={() => { session.handoff = excerpt(preview); session.focus = true; close() }}>{t.confirmContext}</button>
      </div>
    </>}
    {panel === 'tasks' && <>
      <AgentMap {...{ current, session, redraw }}/>
      {session.agent && <AgentWindow key={session.agent} {...{ current, session, redraw }}/>}
      {current.proposalTool && !current.archived && <label class="report" title={t.reportHelp}><input type="checkbox" checked={current.report}
        onChange={e => send({ type: 'report', tab, on: e.currentTarget.checked })}/><span>{t.report}<small>{t.reportHelp}</small></span></label>}
      <div class="map-tasks"><small>{current.proposalTool ? t.connected : t.manualOnly} {!current.report && t.separate}</small>
        {!current.archived && <button class="manual" onClick={() => send({ type: 'createTask', tab })}>
          <Icon name="add"/>{t.manualTask}</button>}</div>
      {current.warning && <small role="alert">{current.warning}</small>}
      {current.proposals?.map(p => <Review key={p.id} current={current} proposal={p}/>)}
    </>}
  </dialog>
}

function Stop({ job }: { job: JobView }) {
  return <button class="stop" aria-label={t.stop + ' · ' + job.title} onClick={() => send({ type: 'cancel', tab: job.id })}>
    <Icon name="debug-stop"/>{t.stop}</button>
}

export function Worker({ job, branch, session, redraw }: Omit<Props, 'current'> & { job: JobView; branch: Conversation }) {
  const result = branch.items.flatMap(i => i.kind === 'assistant' && !i.streaming ? [i.markdown] : []).join('\n\n')
  return <footer>
    <Request session={branch} current={{ ...job.branch, label: job.title + ' · ' + job.branch.label }}/>
    <div class="toolbar"><small>{job.branch.label} · {jobStatus(job)}</small>
      {liveJob(job) && <Stop job={job}/>}</div>
    {result && !liveJob(job) && <button class="transfer" disabled={!!session.pending} onClick={() => {
      send({ type: 'back', tab: job.id })
      session.branch = undefined
      session.truncated = result.length > 16000
      session.preview = excerpt(result).slice(0, 16000)
      session.panel = 'handoff'
      redraw()
    }}><Icon name="arrow-up"/>{t.draftResult}</button>}
  </footer>
}
