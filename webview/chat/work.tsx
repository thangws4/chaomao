import { reveal, source } from './state'
import { Chevron, duration, format, Icon, send, t } from './common'
import { CodeLine, Link, Text } from './markdown'
import { ImagePreview } from './image'
import { Popup } from './popup'
import { Glyph, type GlyphName } from './glyph'
import { activeStep, thoughtSummary, type Item, type Step } from './reader'
import type { Conversation } from './state'

type Props = { tab: string; session: Conversation; running: boolean; redraw: () => void }
type Diff = NonNullable<Item<'tool'>['diffs']>[number]
const glyphs: Record<Item<'tool'>['toolKind'], GlyphName> = { read: 'file', edit: 'pencil', delete: 'trash', move: 'move',
  search: 'search', execute: 'terminal', think: 'brain', fetch: 'globe', switch_mode: 'settings', other: 'wrench' }

// Only unfinished and failed steps replace the kind of work with their state.
function stepGlyph(item: Step, running: boolean): GlyphName {
  if (item.kind === 'thinking') return 'brain'
  if (item.status === 'failed') return 'failed'
  if (!activeStep(item)) return glyphs[item.toolKind] ?? 'wrench'
  return !running ? 'question' : item.status === 'pending' ? 'circle' : 'loading'
}

export function disclosure({ session, redraw }: Pick<Props, 'session' | 'redraw'>, key: string, initial = false, previewGroup?: string) {
  const open = !previewGroup && (session.folds.get(key) ?? initial)
  return {
    'aria-expanded': open, 'aria-controls': key,
    onClick() {
      if (previewGroup) session.folds.set(previewGroup, true)
      session.folds.set(key, !open)
      session.foldRevision++
      redraw()
    }
  }
}

function Counts({ diffs }: { diffs: Diff[] }) {
  return <span class="counts"><b class="added">+{diffs.reduce((a, d) => a + d.added, 0)}</b>
    <b class="removed">−{diffs.reduce((a, d) => a + d.removed, 0)}</b></span>
}

/** `copy` marks a second view of a diff, which must not take the ID of the first. */
export function Changes({ diff, tab, id, index, copy }: { diff: Diff; tab: string; id: string; index: number; copy?: boolean }) {
  const { path, preview } = diff
  return <section id={copy ? undefined : 'diff-' + diff.diffId} class="diff" tabIndex={-1}>
    <div class="toolbar"><Link tab={tab} value={'"' + path + '":1'}>{path}</Link>
      <Counts diffs={[diff]}/>{diff.rewound && <small>{t.rewound}</small>}
      <button onClick={() => send({ type: 'openDiff', tab, id, index })}><Icon name="diff"/>{t.diff}</button>
    </div>
    {preview?.lines.map(({ kind, line, text }, i) => <div class={'line ' + kind +
      (kind === 'context' && i && preview.lines[i - 1].kind === 'context' && line > preview.lines[i - 1].line + 1 ? ' gap' : '')}>
      <span>{line}</span><span>{kind === 'add' ? '+' : kind === 'remove' ? '−' : ''}</span>
      <span class="plain"><CodeLine text={text} path={path}/></span>
    </div>)}
    {preview?.truncated && <small>… {t.more}</small>}
  </section>
}

/** Changes that were made stay visible. The rest of a step, such as a command and its output, opens on request. */
const changed = (item: Step) => item.kind === 'tool' && item.status === 'completed' && !!item.diffs?.length

export function StepRow({ item, previewGroup, ...props }: Props & { item: Step; previewGroup?: string }) {
  const { tab, session, running, redraw } = props
  const toggle = disclosure(props, 'step-' + item.id, false, previewGroup)
  const open = toggle['aria-expanded']
  const time = duration(session.clocks.elapsed([item]))
  if (item.kind === 'thinking') {
    const live = running && item.streaming
    const label = live ? t.liveThought : time ? format(t.thoughtFor, time) : t.thought
    return <div class="thinking">
      <button class="step" {...toggle}><span class="verb"><Glyph name="brain"/><span class={live ? 'live' : undefined}>{label}</span></span>
        <span class="thought-preview">{!open && thoughtSummary(item.text)}</span><Chevron open={open}/></button>
      <div id={toggle['aria-controls']} hidden={!open} class="plain">{open && item.text}</div>
    </div>
  }
  const { status, locations, title, diffs, toolKind, about, plan } = item
  if (plan !== undefined) return <button class="step plan-step" title={t.openPlan} onClick={() => send({ type: 'openPlan', ...source(item, tab) })}>
    <span class="verb"><Icon name="book"/>{t.planRow}</span><span class="link target">{plan}</span></button>
  const fileAction = ['read', 'edit', 'move', 'delete'].includes(toolKind)
  const path = fileAction ? (diffs?.[0]?.path ?? locations[0]?.path) : undefined
  const verb = t.verbs[toolKind] ?? t.verbs.other
  const target = path ?? (title.toLowerCase().startsWith(verb.toLowerCase() + ' ') ? title.slice(verb.length + 1) : title)
  const shell = toolKind === 'execute'
  const full = 'full-' + item.id
  const missing = !running && activeStep(item)
  const label = missing ? t.incomplete : t.tool[status]
  return <div class="tool">
    <button class="step" {...toggle}>
      <span class={'verb ' + status} title={label}><Glyph name={stepGlyph(item, running)}/>{verb}</span>
      {!!diffs?.length && <Counts diffs={diffs}/>}
      <bdi class={'target' + (path ? ' path' : shell && about ? ' about' : '')} title={target}>{shell && about ? about : target}{path && locations[0]?.path === path && locations[0].line ? ':' + locations[0].line : ''}</bdi>
      <span class="sr">{label}</span>{time && <small>{time}</small>}<Chevron open={open}/>
    </button>
    <div id={toggle['aria-controls']} hidden={!open} class="detail">
      {open && <>
        {shell ? <Command item={item} tab={tab} clipped={!session.folds.get(full)} more={() => { session.folds.set(full, true); session.foldRevision++; redraw() }}/>
          : <div class="plain">{title}{status === 'failed' && ' · ' + label}{time && ' · ' + time}</div>}
        {locations.map(({ path, line }) => {
          const row = line && line > 0 ? line : 1
          return <div><Link tab={tab} value={'"' + path + '":' + row}>{path}:{row}</Link></div>
        })}
        {item.output && !shell && <pre tabIndex={0}><Text tab={tab} text={item.output}/></pre>}
        {item.images?.map(({ label, revision }, index) =>
          <ImagePreview key={index + ':' + revision} {...source(item, tab)} {...{ index, label }}/>)}
      </>}
    </div>
    {(open || changed(item)) && !!diffs?.length && <div class="edits">
      {shell && <small class="observed">{t.observed}</small>}
      {diffs.map((diff, index) => <Changes key={diff.diffId} {...{ diff, ...source(item, tab), index }}/>)}
    </div>}
  </div>
}

/** The heading of a finished or running command: what it is for, the command and its output. */
function Command({ item, tab, clipped, more }: { item: Item<'tool'>; tab: string; clipped: boolean; more: () => void }) {
  const output = (item.output ?? '').replace(/\s+$/, '')
  const lines = output && output !== item.about ? output.split('\n') : []
  const hidden = clipped && lines.length > 9 ? lines.length - 7 : 0
  const at = source(item, tab)
  return <div class="terminal">
    <pre class="command" tabIndex={0}>{item.title}</pre>
    {!!lines.length && <pre class="output" tabIndex={0}><Text tab={tab} text={(hidden ? lines.slice(0, 2) : lines).join('\n')}/></pre>}
    {!!hidden && <><div class="toolbar"><button class="more-lines" onClick={more}>{format(t.moreLines, hidden)}<Icon name="chevron-down"/></button></div>
      <pre class="output" tabIndex={0}><Text tab={tab} text={lines.slice(-5).join('\n')}/></pre></>}
    {(!!lines.length || item.status === 'failed') && <div class="toolbar terminal-foot">
      {item.status === 'failed' && <small class="failed">{t.tool.failed}</small>}
      {!!lines.length && <><button onClick={() => send({ type: 'copy', tab: at.tab, text: output.slice(0, 100000) })}>{t.copy}</button>
      <button class="open-output" onClick={() => send({ type: 'openOutput', ...at })}>{t.openOutput}</button></>}</div>}
  </div>
}

/** All changed files of these steps. `group` finds the list that holds a step. */
export function Files({ steps, group, session, redraw, id }: Pick<Props, 'session' | 'redraw'> & { steps: Step[]; id: string; group: (step: string) => string }) {
  const files = new Map<string, { diff: Diff; id: string; step: number }[]>()
  steps.forEach((item, i) => {
    if (item.kind !== 'tool') return
    for (const diff of item.diffs ?? []) {
      if (diff.rewound) continue
      if (!files.has(diff.path)) files.set(diff.path, [])
      files.get(diff.path)!.push({ diff, id: item.id, step: i + 1 })
    }
  })
  if (!files.size) return null
  let previous: string[] = []
  return <Popup id={'tree-' + id} title={t.total}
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
            session.folds.set(group(id), true)
            session.folds.set('step-' + id, true)
            session.foldRevision++
            reveal(session, id, 'diff-' + diff.diffId)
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
  const count = n === 1 ? t.step : format(t.steps, n)
  const label = active ? t.working : time ? format(t.workedFor, time) : t.worked
  const failed = steps.filter(i => i.kind === 'tool' && i.status === 'failed').length
  const page = steps.slice(start - Number(steps[0].id), end - Number(steps[0].id))
  // One line summarizes the older steps of a closed group, except those that changed files.
  const hidden = !open && page.length > 6 ? page.slice(0, -5).filter(item => !changed(item)) : []
  const visible = page.filter(item => !hidden.includes(item))
  return <>
    <div class="work">
      <button class="summary" {...toggle} aria-label={label + ' · ' + count}>
        <span class={active ? 'live' : undefined}>{label}</span>{(active || !time) && ' · ' + count}
      </button>
      {!!failed && <span class="failed">{format(t.failures, failed)}</span>}
      <Files session={props.session} redraw={props.redraw} steps={steps} id={group} group={() => group}/>
      <Chevron open={open}/>
    </div>
    {page.length !== n && <small>{t.continued} · {Number(steps[0].id) < start ? t.earlier : t.later}</small>}
    <div class={open ? 'steps' : 'steps preview'} id={group} onFocusIn={() => {
      // Keep the focused row mounted when the last chunk finishes the group.
      if (active && open) props.session.folds.set(group, true)
    }}>
      {!!hidden.length && <button class="step extra" {...toggle} aria-label={format(t.earlierSteps, hidden.length)} onClick={e => {
        // Opening the group removes this button, so hand its focus to the heading.
        e.currentTarget.closest('article')?.querySelector<HTMLElement>('.summary')?.focus()
        toggle.onClick()
      }}>{[...new Set(hidden.map(item => stepGlyph(item, props.running)))].slice(0, 3).map(name =>
          <Glyph key={name} name={name}/>)}+{hidden.length}</button>}
      {visible.map(item => <StepRow key={item.id} previewGroup={open ? undefined : group} item={item} {...props}/>)}
    </div>
  </>
}
