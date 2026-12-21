import { Chevron, duration, format, Icon, send, t } from './common'
import { Link, Text } from './markdown'
import { Popup } from './popup'
import { activeStep, pageSize, type Item, type Step } from './reader'
import type { Conversation } from './state'

type Props = { tab: string; session: Conversation; running: boolean; redraw: () => void }
type Diff = NonNullable<Item<'tool'>['diffs']>[number]
const icons = { read: 'book', edit: 'edit', delete: 'trash', move: 'go-to-file', search: 'search', execute: 'terminal',
  think: 'lightbulb', fetch: 'globe', switch_mode: 'settings-gear', other: 'tools' }

export function disclosure({ session, redraw }: Pick<Props, 'session' | 'redraw'>, key: string, initial = false) {
  const open = session.folds.get(key) ?? initial
  return {
    'aria-expanded': open, 'aria-controls': key,
    onClick() { session.folds.set(key, !open); session.foldRevision++; redraw() }
  }
}

function Counts({ diffs }: { diffs: Diff[] }) {
  return <span class="counts"><b class="added">+{diffs.reduce((a, d) => a + d.added, 0)}</b>
    <b class="removed">−{diffs.reduce((a, d) => a + d.removed, 0)}</b></span>
}

function Changes({ diff, tab, id, index }: { diff: Diff; tab: string; id: string; index: number }) {
  const { path, preview } = diff
  return <section id={'diff-' + diff.diffId} class="diff" tabIndex={-1}>
    <div class="toolbar"><Link tab={tab} value={'"' + path + '":1'}>{path}</Link>
      <Counts diffs={[diff]}/>
      <button onClick={() => send({ type: 'openDiff', tab, id, index })}><Icon name="diff"/>{t.diff}</button>
    </div>
    {preview?.lines.map(({ kind, line, text }, i) => <div class={'line ' + kind +
      (kind === 'context' && i && preview.lines[i - 1].kind === 'context' && line > preview.lines[i - 1].line + 1 ? ' gap' : '')}>
      <span>{line}</span><span>{kind === 'add' ? '+' : kind === 'remove' ? '−' : ''}</span>
      <span class="plain">{text}</span>
    </div>)}
    {preview?.truncated && <small>… {t.more}</small>}
  </section>
}

export function StepRow({ item, ...props }: Props & { item: Step }) {
  const { tab, session, running } = props
  const toggle = disclosure(props, 'step-' + item.id)
  const open = toggle['aria-expanded']
  const time = duration(session.clocks.elapsed([item]))
  if (item.kind === 'thinking') return <div class="thinking">
    <button class="step" {...toggle}><Icon name="lightbulb"/>{running && item.streaming ? t.liveThought : t.thinking}
      {time && ' ' + time}<Chevron open={open}/></button>
    <div id={toggle['aria-controls']} hidden={!open} class="plain">{item.text}</div>
  </div>
  const { status, locations, title, diffs, toolKind } = item
  const fileAction = ['read', 'edit', 'move', 'delete'].includes(toolKind)
  const path = fileAction ? (diffs?.[0]?.path ?? locations[0]?.path) : undefined
  const verb = t.verbs[toolKind] ?? t.verbs.other
  const target = path ?? (title.toLowerCase().startsWith(verb.toLowerCase() + ' ') ? title.slice(verb.length + 1) : title)
  const missing = !running && activeStep(item)
  const label = missing ? t.incomplete : t.tool[status]
  const icon = missing ? 'question' : { completed: 'check', pending: 'circle-outline', in_progress: 'loading', failed: 'error' }[status]
  return <div class="tool">
    <button class="step" {...toggle} title={[title, path, label, time].filter(Boolean).join(' · ')}>
      <Icon name={icons[toolKind] ?? icons.other}/>{verb}
      <bdi class={'target' + (path ? ' path' : '')}>{target}{path && locations[0]?.path === path && locations[0].line ? ':' + locations[0].line : ''}</bdi>
      {!!diffs?.length && <Counts diffs={diffs}/>}
      <span class={'result ' + status} aria-label={label}><Icon name={icon}/><span>{label}</span></span>
      {time && <small>{time}</small>}<Chevron open={open}/>
    </button>
    <div id={toggle['aria-controls']} hidden={!open} class="detail">
      {open && <>
        <div class="plain">{title}{time && ' · ' + time}</div>
        {locations.map(({ path, line }) => {
          const row = line && line > 0 ? line : 1
          return <div><Link tab={tab} value={'"' + path + '":' + row}>{path}:{row}</Link></div>
        })}
        {item.output && <pre tabIndex={0}><Text tab={tab} text={item.output}/></pre>}
        {diffs?.map((diff, index) => <Changes key={diff.diffId} {...{ diff, tab, id: item.id, index }}/>)}
      </>}
    </div>
  </div>
}

function Files({ steps, group, session, redraw }: Props & { steps: Step[]; group: string }) {
  const files = new Map<string, { diff: Diff; id: string; step: number }[]>()
  steps.forEach((item, i) => {
    if (item.kind !== 'tool') return
    for (const diff of item.diffs ?? []) {
      if (!files.has(diff.path)) files.set(diff.path, [])
      files.get(diff.path)!.push({ diff, id: item.id, step: i + 1 })
    }
  })
  if (!files.size) return null
  let previous: string[] = []
  return <Popup id={'tree-' + group} title={t.total}
    label={<Counts diffs={[...files.values()].flat().map(e => e.diff)}/>}>
    <strong>{t.total}</strong>
    {[...files].sort(([a], [b]) => a.localeCompare(b)).map(([path, edits]) => {
      const parts = path.split('/')
      const folders = parts.slice(0, Math.min(3, parts.length - 1))
      const name = parts.slice(folders.length).join('/')
      const old = previous
      previous = folders
      return <div key={path}>
        {folders.map((folder, i) => folders.slice(0, i + 1).join('/') !== old.slice(0, i + 1).join('/') &&
          <div class="branch" style={{ paddingLeft: i * 12 }}><Icon name="folder-opened"/>{folder}</div>)}
        <div style={{ paddingLeft: folders.length * 12 }}>
          {edits.length > 1 && <div class="branch">{name}<Counts diffs={edits.map(e => e.diff)}/></div>}
          {edits.map(({ diff, id, step }) => <button key={diff.diffId} onClick={() => {
            session.folds.set(group, true)
            session.folds.set('step-' + id, true)
            const position = Number(id)
            const end = session.anchor ?? session.items.length
            if (position < end - pageSize || position >= end)
              session.anchor = Math.min(session.items.length, position + pageSize)
            session.foldRevision++
            session.target = 'diff-' + diff.diffId
            redraw()
          }}><Icon name="file"/>{edits.length > 1 ? '#' + step : name}<Counts diffs={[diff]}/></button>)}
        </div>
      </div>
    })}
  </Popup>
}

export function Work({ steps, active, start, end, ...props }: Props & {
  steps: Step[]; active: boolean; start: number; end: number
}) {
  const group = 'group-' + steps[0].id
  const toggle = disclosure(props, group, active)
  const open = toggle['aria-expanded']
  const time = duration(props.session.clocks.elapsed(steps))
  const n = steps.length
  const label = active ? format(t.working, n) : time ? format(t.workedFor, time, n) : format(t.worked, n)
  const failed = steps.filter(i => i.kind === 'tool' && i.status === 'failed').length
  const visible = steps.filter(item => Number(item.id) >= start && Number(item.id) < end)
  return <>
    <div class="work">
      <button class="summary" {...toggle} aria-label={label} title={label}>{active && <Icon name="loading"/>}
        <span class="full">{label}</span><span class="brief">{time && !active ? time + ' · ' + format(t.steps, n) : label}</span>
      </button>
      {!!failed && <span class="failed">{format(t.failures, failed)}</span>}
      <Files {...props} steps={steps} group={group}/>
      <Chevron open={open}/>
    </div>
    {visible.length !== n && <small>{t.continued} · {Number(steps[0].id) < start ? t.earlier : t.later}</small>}
    <div class="steps" id={group} hidden={!open}>
      {open && visible.map(item => <StepRow key={item.id} item={item} {...props}/>)}
    </div>
  </>
}
