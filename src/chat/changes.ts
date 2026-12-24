import { randomBytes } from 'node:crypto'
import { basename, dirname, join, resolve } from 'node:path'
import { commands, l10n, Uri, type WebviewView, type WebviewViewProvider } from 'vscode'
import { providerNames, type ProviderId } from '../core/types'
import { runningAgents } from './birds'
import type { Segment } from './conversation'
import type { ChatItem, ToolDiff } from './model'
import { localName, project } from './patch'
import { displayText } from './preview'
import type { Session } from './session'
import type { Unclear } from './sharedTree'
import { settledEdits } from './workingTree'
import type { FileIcons } from '../ui/fileIcons'

/** One edit in the transcript of a session, or a change that can be from several ones. `id` and `index` find its diff. */
export type Edit = { session: Session; id: string; index: number } | { unclear: Unclear }
interface Row { key: string; name: string; folder: string; added: number; removed: number; position?: string; positionLabel?: string }
/** The changes of one request. Each step has the reason that the agent gave for its edits. */
export interface ChangeGroup {
  key: string; title: string; provider?: ProviderId; agent: string; files: string
  steps: { note?: string; edits: Row[] }[]
}
/** `birds` has the provider of each running agent, and `running` says it in words. */
export interface ChangesMessage { files: FileIcons; groups: ChangeGroup[]; empty: string; birds: ProviderId[]; running: string }

const edited = (item: ChatItem) => item.kind === 'tool' && item.status === 'completed' && !!item.diffs?.length
const line = (text: string) => displayText(text).replace(/\s+/g, ' ').trim().slice(0, 300)

/** What the agent said last before it went on, without Markdown. */
export function reason(markdown: string) {
  const parts = markdown.replace(/^(`{3,}|~{3,})[\s\S]*?(?:^\1|$(?![\s\S]))/gm, '').split(/\n\s*\n/).map(part =>
    line(part.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/^\s*(?:#+|>|[-*+]|\d+\.)\s+/gm, '').replace(/\*\*|`/g, '')))
  return parts.filter(Boolean).at(-1)?.replace(/:$/, '')
}

/** Shows in the Explorer which agents run, and what they changed and why, until the change is committed. */
export class Changes implements WebviewViewProvider {
  private view?: WebviewView
  private groups: ChangeGroup[] = []
  private birds: ProviderId[] = []
  private edits = new Map<string, Edit>()
  /** When each group appeared, to put the newest first. */
  private readonly order = new Map<string, number>()
  private key?: string
  private parts: Parameters<Changes['update']>[0] = []
  /** All edits by folder and conversation, also the hidden ones. */
  private all = new Map<string, { cwd: string; edits: (ToolDiff & { row: string })[] }>()
  /** Edits that the last commit has. */
  private settled = new Set<string>()
  private checks = 0
  /** The number of changes that the buttons of the diff page know. */
  private known = 0

  constructor(private readonly root: Uri, private readonly open: (edit: Edit, position: string) => void,
    private readonly icons: (names: string[]) => FileIcons) {}

  /** Runs for each piece of a response, so it does the work only when the edits or the running agents differ. */
  update(parts: (Segment & { title?: string })[]) {
    const birds = runningAgents(parts), flown = birds.join() !== this.birds.join()
    this.birds = birds
    const key = JSON.stringify(parts.map(({ id, session }) =>
      [id, session.model.items.flatMap(item => edited(item) && item.kind === 'tool' ? item.diffs!.map(d => d.diffId + !!d.rewound) : []), session.unclear.map(change => change.id)]))
    if (key === this.key) return flown ? this.post() : undefined
    this.key = key
    this.parts = parts
    this.build()
    void this.check()
  }

  /** Hides what was committed in the meantime. Git tells when to look again. */
  async check() {
    const run = ++this.checks
    const found = await Promise.all([...this.all.values()].map(({ cwd, edits }) =>
      // Without an answer from Git, the list stays as it is.
      settledEdits(cwd, edits).catch(() => edits.filter(edit => this.settled.has(edit.row)))))
    // A newer check knows more.
    if (run !== this.checks) return
    const settled = new Set(found.flat().map(edit => edit.row))
    if (settled.size === this.settled.size && [...settled].every(row => this.settled.has(row))) return
    this.settled = settled
    this.build()
  }

  private build() {
    const { parts } = this
    this.edits = new Map()
    this.all = new Map()
    const seen = new Set<string>()
    this.groups = parts.flatMap(part => this.collect(part, seen))
    for (const { key } of this.groups) if (!this.order.has(key)) this.order.set(key, this.order.size)
    this.groups.sort((a, b) => this.order.get(b.key)! - this.order.get(a.key)!)
    this.groups.push(...this.collectUnclear())
    this.post()
  }

  /** `seen` has the changes of the earlier parts. A fork repeats those of its original. */
  private collect({ id: part, account: { provider }, session, title: task }: Segment & { title?: string }, seen: Set<string>) {
    const groups: ChangeGroup[] = [], own: string[] = [], all: (ToolDiff & { row: string })[] = []
    this.all.set(part, { cwd: session.cwd, edits: all })
    let request = '', turn = '', note: string | undefined
    for (const item of session.model.items) {
      if (item.kind === 'user') {
        request = line(item.text)
        turn = item.id
        note = undefined
      } else if (item.kind === 'assistant') note = reason(item.markdown) ?? note
      if (!edited(item)) continue
      const visible = project(item, session.cwd)
      if (visible.kind !== 'tool' || !visible.diffs) continue
      const diffs = [...visible.diffs.entries()].filter(([index, { path, diffId, rewound }]) => {
        const diff = session.model.diffs.get(diffId)
        const same = JSON.stringify([provider, session.cwd, request, path, diff?.oldText, diff?.newText])
        own.push(same)
        const row = [part, item.id, index].join('/')
        if (diff) all.push({ row, path: resolve(session.cwd, path), oldText: diff.oldText, newText: diff.newText })
        return !rewound && !seen.has(same) && !this.settled.has(row)
      })
      if (!diffs.length) continue
      const key = part + '/' + turn
      let group = groups.at(-1)
      if (group?.key !== key) groups.push(group = { key, provider, agent: providerNames[provider], files: '', steps: [],
        title: task ? line(task) : request || l10n.t('Changes without a message') })
      // A command says itself what it is for.
      const why = visible.about ? line(visible.about) : note
      let step = group.steps.at(-1)
      if (!step || step.note !== why) group.steps.push(step = { note: why, edits: [] })
      for (const [index, { path, added, removed }] of diffs) {
        const row = [part, item.id, index].join('/'), folder = dirname(path)
        this.edits.set(row, { session, id: item.id, index })
        step.edits.push({ key: row, name: basename(path), folder: folder === '.' ? '' : folder, added, removed })
      }
    }
    for (const same of own) seen.add(same)
    return this.count(groups)
  }

  /** Changes that commands of several conversations can have made. Each of these conversations has them. */
  private collectUnclear() {
    const seen = new Set<string>(), group: ChangeGroup = { key: 'unclear', title: l10n.t('Not clear which conversation'), files: '', steps: [],
      agent: l10n.t('Commands of several conversations ran at the same time') }
    for (const { session: { cwd, unclear } } of this.parts) for (const change of unclear) {
      const { id, path, oldText, newText, added, removed } = change
      const same = JSON.stringify([path, oldText, newText]), key = 'unclear/' + id, name = localName(cwd, path)
      if (!name || seen.has(same)) continue
      seen.add(same)
      const all = this.all.get('unclear/' + cwd) ?? { cwd, edits: [] }
      this.all.set('unclear/' + cwd, all)
      all.edits.push({ row: key, path, oldText, newText })
      if (this.settled.has(key)) continue
      const note = change.commands.map(line).join(' · ')
      let step = group.steps.find(step => step.note === note)
      if (!step) group.steps.push(step = { note, edits: [] })
      const folder = dirname(name)
      this.edits.set(key, { unclear: change })
      step.edits.push({ key, name: basename(name), folder: folder === '.' ? '' : folder, added, removed })
    }
    return group.steps.length ? this.count([group]) : []
  }

  /** Numbers the edits of each file. */
  private count(groups: ChangeGroup[]) {
    for (const group of groups) {
      const files = new Map<string, Row[]>()
      for (const edit of group.steps.flatMap(s => s.edits)) {
        const path = join(edit.folder, edit.name)
        const rows = files.get(path)
        if (rows) rows.push(edit)
        else files.set(path, [edit])
      }
      for (const rows of files.values()) {
        if (rows.length > 1) rows.forEach((row, i) => {
          row.position = `${i + 1}/${rows.length}`
          row.positionLabel = l10n.t('Edit {0} of {1} in this file', i + 1, rows.length)
        })
      }
      const n = files.size
      group.files = n === 1 ? l10n.t('1 file') : l10n.t('{0} files', n)
    }
    return groups
  }

  /** The changes from top to bottom of the list. */
  private get rows() { return this.groups.flatMap(g => g.steps).flatMap(s => s.edits) }

  /** Opens the change after or before `from` in the list. After the last one comes the first. */
  step(from: Edit | undefined, by: 1 | -1) {
    const { rows } = this
    const at = rows.findIndex(({ key }) => {
      const edit = this.edits.get(key)
      if (!edit || !from) return false
      return 'unclear' in edit ? 'unclear' in from && edit.unclear === from.unclear :
        !('unclear' in from) && edit.session === from.session && edit.id === from.id && edit.index === from.index
    })
    // A change that is committed now has no place in the list.
    const next = at < 0 ? (by > 0 ? 0 : rows.length - 1) : (at + by + rows.length) % rows.length
    if (next !== at) this.show(rows[next]?.key)
  }

  private show(key?: string) {
    const { rows } = this
    const edit = key !== undefined && this.edits.get(key)
    if (edit) this.open(edit, rows.length > 1 ? ` (${rows.findIndex(row => row.key === key) + 1}/${rows.length})` : '')
  }

  post() {
    const { rows } = this
    if (rows.length !== this.known) {
      this.known = rows.length
      void commands.executeCommand('setContext', 'agentAccounts.changes', rows.length)
    }
    if (!this.view) return
    const sum = (key: 'added' | 'removed') => rows.reduce((n, row) => n + row[key], 0)
    this.view.description = rows.length ? `AI Diff +${sum('added')} −${sum('removed')}` : ''
    const running = [...new Set(this.birds)].map(id => `${providerNames[id]} × ${this.birds.filter(b => b === id).length}`).join(' · ')
    void this.view.webview.postMessage({ files: this.icons(rows.map(row => row.name)), groups: this.groups, birds: this.birds, running: running || l10n.t('No agents running'),
      empty: l10n.t('No uncommitted AI changes in the open conversations.') } satisfies ChangesMessage)
  }

  resolveWebviewView(view: WebviewView) {
    this.view = view
    const { webview } = view, dist = Uri.joinPath(this.root, 'dist', 'webview')
    webview.options = { enableScripts: true, localResourceRoots: [dist] }
    // The page starts again each time the view is shown, and then asks for the changes.
    webview.onDidReceiveMessage((message: unknown) => {
      if (message === 'ready') return this.post()
      if (typeof message === 'string') this.show(message)
    })
    view.onDidDispose(() => { if (this.view === view) this.view = undefined })
    const resource = (file: string) => webview.asWebviewUri(Uri.joinPath(dist, file))
    const nonce = randomBytes(24).toString('base64')
    webview.html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src ${webview.cspSource}; script-src 'nonce-${nonce}'">
<link rel="stylesheet" href="${resource('changes.css')}"></head>
<body><script nonce="${nonce}" src="${resource('changes.js')}"></script></body></html>`
  }
}
