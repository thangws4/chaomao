import { Conversation, issue, type Segment, type Job } from './conversation'
import { randomBytes, randomUUID } from 'node:crypto'
import { join, relative, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { commands, l10n, TabInputText, TabInputTextDiff, Uri, ViewColumn, window, workspace, type Disposable, type ExtensionContext, type WebviewPanel, type WebviewView, type WebviewViewProvider } from 'vscode'
import { providerNames, type Account, type ProviderAdapter, type ProviderId, type UsageSnapshot } from '../core/types'
import { ChangeEvent } from '../core/event'
import { inside, realFolder, viaFolder } from '../core/safePath'
import { launchSpec } from './agents'
import { AgentMap } from './agentMap'
import { Attention } from './attention'
import { Bookmarks } from './bookmarks'
import { SessionMarks } from './sessionMarks'
import { Catalogs, findChoice } from './catalog'
import type { Edit } from './changes'
import { proposedEdits, saveEdits } from './edits'
import { dictate, type Prefill } from './editorActions'
import { openFiles, problems } from './editorSync'
import { ClaudeSdk } from './claudeSdk'
import { FollowUps } from './followUps'
import { allowCommand, configurePlugin } from './pluginOptions'
import { Plugins } from './plugins'
import { Limits } from './limits'
import { mentionedFiles } from './mentions'
import { displayText, excerpt } from './preview'
import { result } from './results'
import { display, PatchQueue, project } from './patch'
import { validate, type AccountChoice, type FileAttachment, type HostMessage, type ClientMessage, type TabUsage } from './protocol'
import type { ProposalResult } from './proposals'
import type { Proposal } from './validation'
import { ChatTabs, owner } from './tabs'
import { Session, type Draft, type ForkPoint, type SessionPurpose } from './session'
import { chatStrings } from './strings'
import { Terminals } from './terminals'
import { canResume, type Resume } from '../core/terminalManager'
import { ChatUi } from './ui'
import { diagramAsset } from './ui/diagramAsset'
import { panelHost, placeholder, sideHost, type ChatHost } from './ui/host'
import { Plans } from './ui/plan'
import { Reviews } from './ui/review'
import { Scratch } from './ui/scratch'
import { folders } from './workspace'
import { windowLabel } from '../../webview/format'
import type { AgentMessage, Place } from './ui/protocol'

export const chatViewId = 'agentAccounts.chatView'
export const chatPanelId = 'agentAccounts.chatPanel'
const reportKey = 'agentAccounts.chat.report'

export class ChatView implements WebviewViewProvider {
  private readonly activity = new ChangeEvent()
  private readonly turns = new ChangeEvent<string>()
  readonly onActivity = this.activity.subscribe
  readonly onTurnEnded = this.turns.subscribe
  private readonly transcripts = new ChangeEvent<Segment[]>()
  /** Gives the parts of the open conversations after their transcripts or states changed. */
  readonly onTranscripts = this.transcripts.subscribe

  private view?: ChatHost
  private side?: WebviewView
  private panel?: WebviewPanel
  private where: Place = 'side'
  private notice?: Disposable
  private detach?: () => void
  private readonly ui = new ChatUi(message => { void this.view?.webview.postMessage(message) })
  private ready = false
  private selection?: { tab: string; text: string; files?: FileAttachment[] }
  /** The last news about the editor, so that nothing is sent twice. */
  private editor = ''
  private readonly scratch = new Scratch(uri => this.scratchClosed(uri))
  private readonly reviews = new Reviews(this.scratch)
  private readonly terminals = new Terminals()
  /** Drafts in editor tabs, by the path of their text. */
  private readonly messages = new Map<string, string>()
  /** Keep the last input in memory in case VS Code closes the panel. */
  private readonly drafts = new Map<string, Draft & { remind?: boolean }>()
  private active = ''
  private readonly entries = new Map<string, Conversation>()
  private readonly choices = new Map<string, string>()
  private readonly maps = new WeakMap<Session, AgentMap>()
  private readonly removed = new Set<string>()
  private readonly writers = new Set<Job>()
  private readonly closing = new Map<Promise<void>, string>()
  private readonly queue = new PatchQueue(batch => this.send(batch))
  private readonly tabs: ChatTabs
  private readonly catalogs: Catalogs
  private readonly limits: Limits
  private readonly followUps: FollowUps
  private readonly plugins = new Plugins({
    adapter: account => this.removed.has(account.id) ? undefined : this.providers.get(account.provider), allow: allowCommand, configure: configurePlugin,
    post: (tab, view) => { void this.view?.webview.postMessage({ type: 'plugins', tab, view } satisfies HostMessage) }
  })
  private readonly plans: Plans
  private readonly bookmarks: Bookmarks
  private readonly marks: SessionMarks
  private readonly claudeSdk: ClaudeSdk
  private readonly attention = new Attention((c, part) => { void this.show(c, part) })
  private restored = false
  private disposed = false

  constructor(private readonly context: ExtensionContext, private readonly accounts: () => Account[],
    private readonly providers: ReadonlyMap<ProviderId, ProviderAdapter>, private readonly trace: (line: string, always?: boolean) => void,
    private readonly terminal: (id: string, resume?: Resume) => void,
    private readonly report: (id: string, usage: TabUsage) => void,
    private readonly usage: (id: string) => UsageSnapshot | undefined) {
    this.tabs = new ChatTabs(context.workspaceState)
    this.plans = new Plans(context.extensionUri, message => { void this.view?.webview.postMessage(message) },
      (m, session) => { if (m.type === 'link' || m.type === 'openImage' || m.type === 'copy' || m.type === 'insert') void this.ui.receive(m, session) })
    this.catalogs = new Catalogs(context.globalState)
    this.bookmarks = new Bookmarks(context.workspaceState)
    this.marks = new SessionMarks(context.workspaceState)
    this.claudeSdk = new ClaudeSdk(join(context.globalStorageUri.fsPath, 'claude-agent-sdk'))
    this.limits = new Limits(usage)
    this.followUps = new FollowUps({
      valid: (c, part) => this.valid(c, part), free: (c, part) => this.free(c, part), changed: () => this.queue.schedule(),
      stalled: (c, part, message) => this.stalled(c, part, message)
    }, this.limits)
  }

  private restore() {
    if (this.restored || this.disposed || !workspace.isTrusted) return
    this.restored = true
    const { tabs, active } = this.tabs.restore(this.available(), folders())
    for (const r of tabs) {
      const id = r.group ?? r.id
      const c = this.entries.get(id) ?? this.conversation(id, r.cwd)
      if (c.cwd !== r.cwd) continue
      this.entries.set(id, c)
      const part = this.segment(c, r.account, r.id, r.worker || r.archived ? 'archive' : 'parent')
      if (r.worker) {
        c.jobs.push(Object.assign(part, { title: display(r.worker), live: false, load: r.sessionId,
          outcome: r.outcome ?? 'interrupted' as const }))
      } else {
        c.segments.push(part)
        c.archived = !!r.archived
        if (r.archived) part.load = r.sessionId
        else void this.start(c, part, r.sessionId, r.empty === true ? 'restore-empty' : 'restore-primary')
      }
    }
    for (const c of this.entries.values()) if (!c.current) c.archived = true
    if (this.entries.has(active)) this.active = active
  }

  private conversation(id: string, cwd: string) {
    const c = new Conversation(id, cwd)
    c.report = this.context.globalState.get<boolean>(reportKey) === true
    return c
  }

  /** The session can take a prompt that the user did not type. */
  private free(c: Conversation, part: Segment) {
    const { session } = part
    return this.valid(c, part) && c.current === part && !c.archived && !c.switching && !c.submitting && !this.writers.size &&
      session.status === 'idle' && !session.hasQueuedPrompt
  }

  private looking(c: Conversation) { return this.attention.looking(this.view, this.active === c.id) }

  private async show(c: Conversation, part: Segment) {
    if (!this.valid(c)) return
    this.active = c.id
    await this.focus()
    this.save()
    this.queue.schedule()
    if (part === c.current) c.viewing = undefined
    if (part === c.current || c.jobs.some(job => job === part)) void this.view?.webview.postMessage({ type: 'reveal', tab: c.id, part: part.id } satisfies HostMessage)
  }

  private stalled(c: Conversation, part: Segment, message: string) {
    if (!this.looking(c)) {
      c.unread = true
      this.attention.notify(c, part, this.name(part) + ': ' + message)
    }
    this.queue.schedule()
  }

  /** Runs after each turn. A turn that goes on by itself has not finished yet. */
  private ended(c: Conversation, part: Segment) {
    this.turns.fire(part.account.id)
    const { turnFailed, quota, lifetime, turnStartedAt } = part.session
    if (!turnFailed && !quota && !lifetime.signal.aborted) this.limits.clear(part.account.id, turnStartedAt)
    if (part !== c.current) return
    this.followUps.ended(c, quota)
    setTimeout(() => {
      const { session } = part
      if (!this.valid(c, part) || c.current !== part || session.mayWrite || (c.results.length && !session.turnFailed) || this.looking(c)) return
      c.unread = true
      this.queue.schedule()
      this.attention.notify(c, part, session.quota ? l10n.t('{0} reached its usage limit.', this.name(part)) :
        session.turnFailed ? l10n.t('{0} stopped before it finished.', this.name(part)) : l10n.t('{0} has finished.', this.name(part)))
    }, 1000)
  }

  private name({ account }: Segment) { return providerNames[account.provider] + ' · ' + display(account.label) }

  private returnDraft(tab: string, draft: Draft & { remind?: boolean }) {
    if (!this.entries.has(tab)) return
    // The webview may close before it can report the combined draft.
    const before = this.drafts.get(tab)
    this.drafts.set(tab, before ? {
      text: [draft.text, before.text].filter(Boolean).join('\n'), remind: draft.remind || before.remind,
      attachments: [...draft.attachments ?? [], ...before.attachments ?? []]
    } : draft)
    if (this.ready) void this.view?.webview.postMessage({ type: 'draft', tab, ...draft } satisfies HostMessage)
  }

  private flushDrafts() {
    for (const [tab, draft] of this.drafts) void this.view?.webview.postMessage({ type: 'draft', tab, ...draft } satisfies HostMessage)
  }

  private async focus() {
    if (this.panel) this.panel.reveal(this.panel.viewColumn)
    else await commands.executeCommand(chatViewId + '.focus')
    // VS Code may finish the focus command before resolving the webview.
    this.restore()
  }

  async resume() {
    if (!workspace.isTrusted) return
    await this.focus()
    await this.terminalAction('resume')
  }

  isRunning(accountId: string) {
    for (const { account, session } of [...this.entries.values()].flatMap(c => c.all)) {
      if (account.id === accountId && session.running) return true
    }
    return false
  }

  openChange(edit: Edit, position: string) {
    this.ui.openDiff(edit, position).catch(() => window.showWarningMessage(l10n.t('Could not complete this action in chat.')))
  }

  editAt(uri: Uri) { return this.ui.editAt(uri) }

  refresh() {
    if (!workspace.isTrusted) return this.revoke()
    if (this.view) this.queue.schedule()
  }

  async sendSelection() {
    const editor = window.activeTextEditor
    if (!workspace.isTrusted || !editor || editor.selection.isEmpty) return
    const { document: { uri, isDirty }, selection } = editor
    const text = editor.document.getText(selection)
    const cwd = this.folder
    // The agent reads the lines from the disk. Text that is not there goes into the message.
    if (cwd && !isDirty && this.ui.place(cwd, uri, selection)) return this.prefill({ text: '', places: [{ uri, range: selection }] })
    if (text.length > 100000) return void window.showWarningMessage(l10n.t('The selection is too long.'))
    await this.prefill({ text })
  }

  /** The folder of the open conversation, or of the next one. */
  get folder() {
    const file = window.activeTextEditor?.document.uri
    return this.entries.get(this.active)?.cwd ?? (file && workspace.getWorkspaceFolder(file)?.uri.fsPath) ?? folders()[0]
  }

  /** The agent that gets the next message. */
  get activeName() {
    const c = this.entries.get(this.active)
    return c?.current && !c.archived ? this.name(c.current) : undefined
  }

  /** Puts text and files in the message box. The user reads the message and sends it. */
  async prefill({ text, places = [] }: Prefill, another = false) {
    if (!workspace.isTrusted) return
    await this.focus()
    if (another || !this.active) {
      if (!await this.open()) return
      // Publish the new tab before its selection, even if the patch timer has not fired.
      this.send(new Map())
    }
    const c = this.entries.get(this.active)
    if (!c || this.disposed || !workspace.isTrusted) return
    const files = places.flatMap(({ uri, range }) => this.ui.place(c.cwd, uri, range) ?? [])
    this.selection = { tab: c.id, text: displayText(text), ...(files.length && { files }) }
    this.flushSelection()
  }

  /** Tells the chat which file the user looks at. */
  editorChanged() {
    const c = this.entries.get(this.active)
    if (!this.ready || !this.view || !c || !workspace.isTrusted) return
    const message: HostMessage = { type: 'editor', tab: c.id, file: this.ui.openFile(c.cwd) }
    const text = JSON.stringify(message)
    if (text === this.editor) return
    this.editor = text
    void this.view.webview.postMessage(message)
  }

  private readonly reviewKey = (part: Segment, id: string) => part.id + ':' + id

  /** Opens what a request would change, so that the user can edit it. */
  private async review(part: Segment, id: string) {
    const { session } = part
    const proposal = session.proposal(id)
    if (!proposal) return
    const edits = await proposedEdits(proposal.diffs, proposal.all, session.cwd, folders()).catch(() => undefined)
    if (!edits) return void window.showWarningMessage(l10n.t('This change cannot be edited here, for example because the file has changed or is outside the project. You can still allow or deny it.'))
    // The request can be over by now.
    if (!session.proposal(id)) return
    await this.reviews.open(this.reviewKey(part, id), edits)
    session.reviewing(id, true)
  }

  /** Answers a request with the version in the editor. */
  private async decide(part: Segment, id: string, accept: boolean) {
    const { session } = part
    const item = session.model.items[Number(id)]
    const result = this.reviews.result(this.reviewKey(part, id))
    if (!result || item?.kind !== 'permission') return
    const { edits, changed } = result
    const option = (kind: string) => item.options.findIndex(o => o.kind === kind)
    if (!accept || !edits.length) return session.choose(id, option('reject_once'))
    if (!changed) return session.choose(id, option('allow_once'))
    try {
      const done = await session.allowEdited(id, edits, async () => {
        const paths = edits.map(({ path }) => resolve(session.cwd, path))
        if (workspace.textDocuments.some(doc => doc.isDirty && paths.includes(viaFolder(session.cwd, doc.uri.fsPath)))) throw new Error('dirty')
        await saveEdits(edits, session.cwd, folders())
      })
      if (!done) void window.showInformationMessage(l10n.t('Answer the earlier request in the chat first.'))
    } catch { void window.showWarningMessage(l10n.t('Could not save your version, because the file has changed. Save or close the file, then try again.')) }
  }

  /** The text that a command of the editor title is for. */
  private static target(uri?: Uri) {
    const input = window.tabGroups.activeTabGroup.activeTab?.input
    return uri ?? (input instanceof TabInputTextDiff ? input.modified : input instanceof TabInputText ? input.uri : undefined)
  }

  decideReview(accept: boolean, uri?: Uri) {
    const key = this.reviews.find(ChatView.target(uri))
    for (const c of this.entries.values()) for (const part of c.all) {
      if (key?.startsWith(part.id + ':') && this.valid(c, part)) return this.decide(part, key.slice(part.id.length + 1), accept)
    }
  }

  private async write(c: Conversation, text: string, speak: boolean) {
    const uri = this.scratch.add(l10n.t('Message') + '.md', text)
    this.messages.set(uri.path, c.id)
    try { await window.showTextDocument(uri, { preview: false }) }
    catch { return this.scratchClosed(uri) }
    if (speak) await dictate()
  }

  /** Puts the text of an editor tab back in the message box. */
  async useMessage(uri?: Uri) {
    const target = ChatView.target(uri)
    if (target && this.messages.has(target.path)) await this.scratch.close(target)
  }

  private scratchClosed(uri: Uri) {
    const tab = this.messages.get(uri.path)
    const key = this.reviews.find(uri)
    if (tab !== undefined) {
      const text = this.scratch.text(uri)
      this.messages.delete(uri.path)
      this.scratch.forget(uri)
      if (!text || !this.entries.has(tab)) return
      this.returnDraft(tab, { text: text.slice(0, 100000) })
      void this.focus()
    } else if (key) {
      // Without its tab, the change goes back to what the agent asked for.
      this.reviews.close(key)
      for (const part of [...this.entries.values()].flatMap(c => c.all)) {
        if (key.startsWith(part.id + ':')) part.session.reviewing(key.slice(part.id.length + 1), false)
      }
    }
  }

  private flushSelection() {
    if (!this.ready || !this.view?.visible || !this.selection) return
    const message: HostMessage = { type: 'selection', ...this.selection }
    this.selection = undefined
    void this.view.webview.postMessage(message)
  }

  async open(id?: string, preferredCwd?: string) {
    const file = window.activeTextEditor?.document.uri
    const cwd = preferredCwd ?? (file && workspace.getWorkspaceFolder(file)?.uri.fsPath) ?? folders()[0]
    if (!workspace.isTrusted || !cwd || !folders().includes(cwd)) {
      void window.showWarningMessage(l10n.t('Open a trusted folder to use chat.'))
      return
    }
    const choices = this.available().map(a => ({ label: a.label, description: providerNames[a.provider], id: a.id }))
    if (!choices.length) {
      void window.showInformationMessage(l10n.t('Add an account in the sidebar before opening chat.'))
      return
    }
    const selected = id ?? (await window.showQuickPick(choices, { title: l10n.t('Open Chat') }))?.id
    if (!selected || this.disposed || !workspace.isTrusted) return
    await this.focus()
    const account = this.available().find(a => a.id === selected)
    if (!account || this.disposed || !workspace.isTrusted || !folders().includes(cwd)) return
    this.add(account, cwd, randomUUID())
    return true
  }

  private valid(c: Conversation, part?: Segment) {
    return !this.disposed && workspace.isTrusted && this.entries.get(c.id) === c && folders().includes(c.cwd) &&
      (!part || (c.all.includes(part) && !part.closing && this.available().some(a => owner(a) === owner(part.account))))
  }

  private available() {
    return this.accounts().filter(a => !this.removed.has(a.id) && this.providers.has(a.provider) &&
      (a.provider !== 'antigravity' || a.isSystemDefault))
  }

  private choice(account: Account) {
    const hash = owner(account)
    if (!this.choices.has(hash)) this.choices.set(hash, randomUUID())
    return this.choices.get(hash)!
  }

  private account(key: string) {
    return this.available().find(a => this.choice(a) === key)
  }

  private segment(c: Conversation, account: Account, id: string, role: 'parent' | 'read' | 'write' | 'archive'): Segment {
    let running = false, waiting = false, limited = false
    const session = new Session(c.cwd, index => {
      if (!this.valid(c, part)) {
        if (!workspace.isTrusted && !this.disposed) this.revoke()
        return
      }
      this.queue.schedule(id, index)
      if (index !== undefined) {
        this.plans.changed(id, session, index, this.looking(c) && part === c.current)
        this.bookmarks.restore(account, session, index)
        const item = session.model.items[index]
        if (item?.kind === 'permission' && item.resolved !== undefined) this.reviews.close(this.reviewKey(part, item.id))
      }
      if (running !== session.running) {
        running = session.running
        this.activity.fire()
      }
      if (limited !== session.quota) {
        limited = session.quota
        if (limited) this.limits.mark(account.id)
      }
      if (session.status === 'idle' && c.results.length && part === c.current) this.followUps.deliver(c)
      if (waiting !== (session.status === 'permission')) {
        waiting = !waiting
        if (waiting && !this.looking(c)) this.attention.notify(c, part, l10n.t('{0} needs your answer.', this.name(part)))
      }
    }, (line, always) => this.trace(always ? account.provider + ' ' + line : line, always), value => {
      if (this.valid(c, part) && role !== 'archive') this.report(account.id, value)
    }, () => this.ended(c, part), role === 'parent' ? {
      agents: () => this.team(c),
      propose: task => !this.valid(c, part) || c.current !== part || c.archived ? { error: 'Proposal unavailable.' } : this.propose(c, part, task),
      read: id => this.readTask(c, part, id), problems: path => problems(c.cwd, path),
      openFiles: () => openFiles(c.cwd), terminals: (filter, limit) => this.terminals.recent(c.cwd, filter, limit)
    } : undefined, role === 'read', () => this.valid(c, part) && (role === 'parent'
      ? c.current === part && !c.archived && !this.writers.size
      : c.jobs.some(job => job === part && job.live && !job.outcome)))
    const part: Segment = { account, session, id }
    // A task has no input box of its own, and the main one belongs to another agent.
    if (role === 'parent') { session.onDraft = draft => this.returnDraft(c.id, draft); session.browser = c.browser }
    return part
  }

  /** A limit belongs to the account and ends when its windows reset. The other problems belong to the last session. */
  private issue(account: Account, found?: AccountChoice['issue']) {
    return found && found !== 'quota' ? found : this.limits.limited(account.id) ? 'quota' : undefined
  }

  private accountChoices(c: Conversation): AccountChoice[] {
    return this.available().map(a => {
      const part = [...c.segments, ...c.jobs].reverse().find(p => owner(p.account) === owner(a))
      const problem = this.issue(a, c.failedTarget?.id === owner(a) ? c.failedTarget.issue : part && issue(part))
      const until = this.limits.limited(a.id)?.until
      return { id: this.choice(a), name: display(a.label), provider: a.provider, issue: problem,
        current: !c.archived && !!c.current && owner(c.current.account) === owner(a), ...this.limits.room(a.id), ...(until && { left: 0, freeAt: until }) }
    })
  }

  // Provider labels are empty for the common windows, so the name comes from the length. The agent reads English.
  private static readonly windowNames = { week: 'Week', primary: 'Primary', secondary: 'Secondary', hours: 'hours', minutes: 'minutes' }

  // The main agent reads this text to choose who does a task, so its provider receives it:
  // account labels, usage and the Codex home. It never contains a credential.
  private team(c: Conversation) {
    const choices = this.accountChoices(c)
    return JSON.stringify({
      accounts: this.available().map((a, i) => {
        const { id, name, provider, issue, current, left, freeAt } = choices[i]
        const usage = this.usage(a.id)
        return {
          account: id, name, provider, current, access: provider === 'codex' ? 'read-only' : 'can edit files after the user allows it',
          status: issue === 'quota' || left === 0 ? 'limit reached' : issue === 'auth' || usage?.status === 'not_signed_in' ? 'sign-in required' : issue ? 'available, last session failed' : 'available',
          availableAt: freeAt && new Date(freeAt).toISOString(),
          usage: usage?.windows.filter(w => !w.disabled).map(w => ({ window: display(windowLabel(w, ChatView.windowNames)), usedPercent: w.usedPercent, remaining: w.remainingAmount,
            resetsAt: w.resetsAt && new Date(w.resetsAt).toISOString() })),
          shell: provider !== 'codex' ? undefined : a.homeDir ? "CODEX_HOME='" + a.homeDir.replaceAll("'", "'\\''") + "'" : 'CODEX_HOME="$HOME/.codex"'
        }
      }),
      // A CLI without an entry has not been opened yet. Leave out the model to use its default.
      providers: this.catalogs.all
    })
  }

  private readTask(c: Conversation, part: Segment, id: string) {
    if (!c.report) return { error: 'The user has not allowed task results to come back to you.' }
    if (c.pending.has(id)) return 'The task waits for the user to start it.'
    const job = c.jobs.find(job => job.id === id && job.parent === part.id)
    if (!job) return { error: 'Unknown task.' }
    // Do not send it again.
    if (job.outcome) {
      job.read = true
      c.results = c.results.filter(other => other !== job)
    }
    return result(job)
  }

  private propose(c: Conversation, part: Segment, { account, model, effort, ...task }: Proposal): ProposalResult {
    const target = account === undefined ? undefined : this.account(account)
    if (account !== undefined && !target) return { error: 'Unknown account. Use an account ID from list_agents.' }
    if (!target && (model ?? effort) !== undefined) return { error: 'Choose an account for this model or effort.' }
    const known = target && this.catalogs.all[target.provider]
    const id = model && known ? findChoice(known.models, model)?.id : model
    if (model && !id) return { error: 'Unknown model. Available: ' + known!.models.map(m => m.id).join(', ') }
    // The levels depend on the model, so an unknown one is checked when the task starts.
    const level = effort && (findChoice(known?.efforts, effort)?.id ?? effort)
    const settings = { ...(id && { model: display(id) }), ...(level && { effort: display(level) }) }
    const proposal = c.propose({ ...task, ...(account && { account }), ...settings })
    if (!proposal) return { error: 'Too many proposals are waiting for the user.' }
    this.queue.schedule()
    // Codex runs in a read-only sandbox, so its tasks need no approval. An account that cannot work now, or a full window,
    // leaves the choice to the user. One failed task, such as a wrong model, does not block the next one.
    const choice = this.accountChoices(c).find(a => a.id === account)
    c.authors.set(proposal, part.id)
    if (account && target?.provider === 'codex' && this.jobs().length < 4 && choice?.issue !== 'quota' && choice?.issue !== 'auth' && choice?.left !== 0) {
      const { title, task: text } = c.pending.get(proposal)!
      void this.run(c, { type: 'runTask', tab: c.id, id: proposal, account, value: { title, task: text }, access: 'read', ...settings })
    }
    return { id: proposal, state: c.pending.has(proposal) ? 'pending' : 'started', report: c.report }
  }

  private start(c: Conversation, part: Segment, load?: string, purpose?: SessionPurpose, fork?: ForkPoint) {
    if (!this.valid(c, part)) return Promise.resolve(false)
    const { account, session } = part
    const spec = launchSpec(this.context.extensionPath, account, this.providers.get(account.provider)!, session.lifetime.signal,
      () => this.claudeSdk.load())
      .then(value => this.valid(c, part) ? value : undefined)
    session.start(spec, load, purpose, fork)
    void session.opened.then(ok => {
      if (!ok) return
      this.catalogs.learn(account.provider, session.header)
      if (load && session.sessionId === load) this.marks.read(account, load)
    })
    return session.opened
  }

  private add(account: Account, cwd: string, id: string, load?: string, fork?: ForkPoint) {
    if (!this.available().some(a => owner(a) === owner(account))) return
    const c = this.conversation(id, cwd)
    this.entries.set(id, c)
    const part = this.segment(c, account, id, 'parent')
    c.segments.push(part)
    this.active = id
    void this.start(c, part, load, fork ? undefined : load ? 'restore-primary' : 'new-primary', fork)
    this.queue.schedule()
    return part.session
  }

  /** Gives a session the settings of an earlier one. The user has already allowed its mode in this conversation. */
  private async adopt(session: Session, { model, effort, mode }: Session['header']) {
    if (model && session.header.models?.some(m => m.id === model)) await session.prepare({ model, effort: effort?.current })
    if (mode && mode !== session.header.mode) await session.configure({ mode }, () => Promise.resolve(true))
  }

  /** Opens a new conversation with everything before a message, and puts the message in its input box. */
  private async fork({ account, session }: Segment, index: number) {
    const { model: { items, marks }, sessionId, cwd, header } = session
    const item = items[index]
    if (item?.kind !== 'user' || !item.fork || !sessionId) return
    const at = marks.get(index)?.cursor
    const id = randomUUID()
    const next = this.add(account, cwd, id, undefined, at ? { sessionId, at } : undefined)
    if (!next) return
    // The chat must know the new tab before its draft arrives.
    this.send(new Map())
    const attachments = mentionedFiles(item.text, item.attachments)
    this.returnDraft(id, { text: item.text, remind: item.attachments.length > attachments.length, ...(attachments.length && { attachments }) })
    if (await next.opened) await this.adopt(next, header)
  }

  /** Restores the files that Claude edited since a message, after the user has seen which ones. */
  private async rewind(c: Conversation, part: Segment, index: number, fork: boolean) {
    const { session } = part
    const item = session.model.items[index]
    if (item?.kind !== 'user' || !item.rewind) return
    const ready = () => {
      if (!this.valid(c, part) || c.current !== part || c.archived) return false
      if (this.free(c, part) && !session.mayWrite) return true
      void window.showWarningMessage(l10n.t('Wait until the agents finish, or stop them, before you rewind the code.'))
      return false
    }
    if (!ready()) return
    try {
      const paths = await session.rewind(index)
      if (!paths) return void window.showWarningMessage(l10n.t('Claude Code has no saved files for this message, so the code cannot be rewound to it.'))
      if (paths.length) {
        // The CLI can name the folder without its links.
        const folder = await realFolder(c.cwd)
        const local = (path: string) => [c.cwd, folder].filter(root => inside(root, path)).map(root => relative(root, path))[0] ?? path
        const files = paths.map(local)
        const action = l10n.t('Rewind code')
        const list = [...files.slice(0, 15), ...(files.length > 15 ? [l10n.t('… and {0} more', files.length - 15)] : [])].join('\n')
        if (await window.showWarningMessage(l10n.t('Rewind these files to before this message?'), { modal: true,
          detail: list + '\n\n' + l10n.t('All later changes in these files are lost, also your own. Other files stay as they are, for example files that only a shell command changed.') }, action) !== action || !ready()) return
        // No prompt can start while the files change.
        c.submitting = true
        try { if (!await session.rewind(index, true)) throw new Error('rewind') }
        finally { c.submitting = false }
        // shortcut: a reload replays the history without this mark. Save it with the tab if that confuses users.
        session.model.rewind(index, path => files.includes(local(resolve(c.cwd, path))))
        session.model.put({ kind: 'notice', id: session.model.nextId, text: l10n.t('Rewound the code. Restored files:') + '\n' + list })
        this.followUps.deliver(c)
      } else if (!fork) void window.showInformationMessage(l10n.t('Claude has not edited any files since this message.'))
    } catch { return void window.showErrorMessage(l10n.t('Could not rewind the code.')) }
    if (fork) await this.fork(part, index)
  }

  /** Opens the same conversation again, for example to load changed plugins. */
  private async restart(c: Conversation) {
    const { current } = c
    if (!current || !c.canSwitch || (c.archived && !c.reopen)) return
    if (this.writers.size || current.session.mayWrite) {
      if (this.writers.size) c.warnWriter()
      else c.warning = l10n.t('Background work is still running. Restart the session when it ends.')
      return this.queue.schedule()
    }
    const { sessionId, mayHaveHistory, header } = current.session
    // Codex lets only one process write to a conversation, so the old one stops first.
    const next = await this.replace(c, current.account, { load: sessionId, purpose: !sessionId ? 'new-primary' : mayHaveHistory ? 'restore-primary' : 'restore-empty' })
    if (!next) return
    c.segments.splice(c.segments.indexOf(current), 1)
    // The tasks belong to the agent that goes on.
    for (const job of c.jobs) if (job.parent === current.id) job.parent = next.id
    for (const [id, author] of c.authors) if (author === current.id) c.authors.set(id, next.id)
    this.send()
    await this.adopt(next.session, header)
    this.followUps.moved(c)
  }

  private async switch(c: Conversation, account: Account) {
    if (c.reopen && c.current && owner(account) === owner(c.current.account)) return this.restart(c)
    if (!c.canSwitch || (!c.archived && c.current && owner(account) === owner(c.current.account))) return
    if (await this.replace(c, account)) {
      this.followUps.close(c)
      c.pending.clear()
      c.authors.clear()
    } else this.followUps.deliver(c)
    this.send()
  }

  /** Opens a new session behind the current one. With `again`, it takes over the same conversation of the CLI. */
  private async replace(c: Conversation, account: Account, again?: { load?: string; purpose: SessionPurpose }) {
    const previous = c.current
    const next = c.switching = this.segment(c, account, randomUUID(), 'parent')
    c.warning = undefined
    c.failedTarget = undefined
    this.queue.schedule()
    if (again && previous) await this.stop(previous)
    const ok = c.switching === next && await this.start(c, next, again?.load, again?.purpose)
    if (c.switching !== next) return
    const valid = this.valid(c, next)
    c.switching = undefined
    if (!ok || !valid || next.session.status !== 'idle') {
      c.failedTarget = { id: owner(account), issue: issue(next) ?? 'failed' }
      c.warning = again ? l10n.t('Could not open {0} again. Select it to try again, or continue with another account.', display(account.label)) :
        l10n.t('Could not open {0}. The previous session is still available.', display(account.label))
      if (again) {
        c.archived = c.reopen = true
        this.followUps.close(c)
      }
      void this.stop(next)
      this.send()
      return
    }
    if (previous) void this.stop(previous)
    c.archived = c.reopen = false
    c.segments.push(next)
    return next
  }

  private jobs() { return [...this.entries.values()].flatMap(c => c.jobs).filter(job => job.live) }

  private async run(c: Conversation, m: Extract<ClientMessage, { type: 'runTask' }>) {
    const account = this.account(m.account)
    if (!account || !c.pending.has(m.id) || c.archived || c.switching || !this.valid(c)) return
    // Only Codex's pinned read-only sandbox is accepted for analysis. "plan"
    // is not a filesystem boundary. Serialize writers across all roots (aliases).
    const writing = m.access === 'write'
    const requiredAccess = account.provider === 'codex' ? 'read' : 'write'
    if (m.access !== requiredAccess) return
    const jobs = this.jobs()
    if (jobs.length >= 4) c.warning = l10n.t('At most 4 subagents can run at once.')
    else if (writing && (this.writers.size || this.closing.size || [...this.entries.values()].some(other =>
      other.submitting || other.switching || other.current?.session.mayWrite))) c.warnWriter()
    else c.warning = undefined
    this.queue.schedule()
    if (c.warning) return
    // Consume before launchSpec's first await, including failed and cancelled starts.
    c.pending.delete(m.id)
    const job: Job = Object.assign(this.segment(c, account, m.id, m.access), {
      title: display(excerpt(m.value.title)), live: true, startedAt: Date.now(), parent: c.authors.get(m.id)
    })
    c.authors.delete(m.id)
    c.jobs.push(job)
    if (writing) this.writers.add(job)
    const ok = await this.start(c, job)
    const ready = () => ok && this.valid(c, job) && !job.outcome && job.session.status === 'idle'
    if (ready()) await job.session.prepare(m)
    if (ready()) {
      await job.session.prompt(m.value.task)
      // The user can decline a request and tell the task what to do instead.
      while (job.session.redirecting && !job.outcome) await job.session.redirecting
      await this.quiet(job)
    }
    job.endedAt = Date.now()
    job.outcome ??= job.session.quota ? 'quota' :
      (!ok || job.session.status !== 'idle' || job.session.turnFailed ? 'failed' : 'completed')
    await this.stop(job)
    this.writers.delete(job)
    job.live = false
    if (this.valid(c) && c.jobs.includes(job)) {
      if (job.outcome === 'cancelled') this.send()
      else this.queue.schedule()
      this.followUps.finished(c, job)
      if (!c.results.includes(job) && job.outcome !== 'cancelled' && !this.looking(c)) {
        c.unread = true
        this.attention.notify(c, job, l10n.t('The task "{0}" has ended.', job.title))
      }
    }
    // A task that could edit files held back every other conversation.
    if (writing) for (const other of this.entries.values()) this.followUps.deliver(other)
  }

  // The CLI can answer while its background commands still run, and then
  // continue on its own. Closing it at that point would cut the work short.
  private async quiet(job: Job) {
    const { session, account } = job
    if (account.provider !== 'claude') return
    for (let calm = 0; calm < 2 && !job.outcome && !session.turnFailed && !session.lifetime.signal.aborted;) {
      calm = session.mayWrite ? 0 : calm + 1
      if (calm < 2) await sleep(250)
    }
  }

  private async agents(c: Conversation, part: Segment, m: AgentMessage) {
    const { session } = part
    const post = (message: HostMessage) => { if (this.valid(c, part) && c.current === part) void this.view?.webview.postMessage(message) }
    let map = this.maps.get(session)
    if (!map) this.maps.set(session, map = new AgentMap(part, () => this.available()))
    if (m.type === 'map') return post({ type: 'map', tab: m.tab, nodes: await map.nodes(c.jobs) })
    if (m.type === 'task') {
      const detail = await map.detail(m.id)
      return detail && post({ type: 'task', tab: m.tab, id: m.id, detail })
    }
    // The map belongs to this session, so a request can never reach another account.
    await map.nodes(c.jobs)
    const target = map.target(m.id)
    let accepted = false
    if (target && this.valid(c, part) && c.current === part && !c.switching && !this.writers.size && !c.submitting) {
      const { name, id, run, shared } = target
      const task = id.startsWith('item-') ? l10n.t('the subagent "{0}"', name) :
        target.subagent ? l10n.t('the subagent "{0}" (ID {1})', name, id) : l10n.t('the background task "{0}" (ID {1})', name, id)
      const ref = shared ? l10n.t('the Codex session {0} of {1}', run ?? '', task) : task
      const text = m.change === undefined ? l10n.t('Stop {0} now. Do not start it again.', ref) + (shared ? ' ' + l10n.t('Keep its other sessions running.') : '')
        : target.subagent ? l10n.t('Tell {0} to change this: {1}\n\nIf it already went the wrong way, stop it and start it again with this change.', ref, m.change)
          : l10n.t('Change {0}: {1}\n\nStop it, then continue it with this change. Keep the work that is already finished.', ref, m.change) +
            (run ? ' ' + l10n.t('Resume its Codex session {0} if you can.', run) : '')
      this.followUps.reset(c)
      accepted = session.status === 'running' ? await session.interject(text) : session.send(text)
    }
    post({ type: 'steer', tab: m.tab, id: m.id, accepted })
  }

  private async terminalAction(action: 'login' | 'resume') {
    const c = this.entries.get(this.active)
    const part = c?.current
    if (!c || !part || c.viewing || c.archived || !c.canSwitch || !this.valid(c) || this.writers.size) return
    const { account, session } = part
    const { sessionId, cwd } = session
    if (action === 'login') {
      if (session.status !== 'failed' || session.model.items.at(-1)?.kind !== 'auth') return
    } else if (session.status !== 'idle' || !canResume(account.provider, sessionId)) return
    if (c.segments.length === 1 && !c.jobs.length) await this.remove(c.id)
    else {
      c.archived = true
      c.pending.clear()
      this.followUps.close(c)
      this.queue.schedule()
      await this.stop(part)
    }
    if (!this.disposed && workspace.isTrusted && folders().includes(cwd) &&
        this.available().some(a => owner(a) === owner(account))) {
      this.terminal(account.id, action === 'resume' && sessionId ? { sessionId, cwd } : undefined)
    }
  }

  private visibility(visible: boolean) {
    void commands.executeCommand('setContext', 'agentAccounts.chatVisible', visible)
    if (!visible) this.focused(false)
  }

  private focused(value: boolean) {
    void commands.executeCommand('setContext', 'agentAccounts.chatFocused', value)
  }

  async place(where: Place) {
    if (this.disposed || !workspace.isTrusted) return
    if (where === 'side') {
      this.panel?.dispose()
      return this.focus()
    }
    if (this.panel) {
      this.panel.reveal(where === 'editor' && this.where === 'window' ? ViewColumn.One : this.panel.viewColumn)
      if (where === this.where) return
      this.where = where
      if (this.ready) this.ui.settings(where)
    } else {
      // Diffs open in the first column and must not cover the question about them.
      const panel = window.createWebviewPanel(chatPanelId, l10n.t('Agent Chat'), ViewColumn.Beside,
        { retainContextWhenHidden: true, enableScripts: true, localResourceRoots: [this.dist] })
      this.openPanel(panel, where)
    }
    if (where === 'window') await commands.executeCommand('workbench.action.moveEditorToNewWindow')
  }

  async deserializeWebviewPanel(panel: WebviewPanel, state: unknown) {
    if (this.disposed || !workspace.isTrusted || this.panel) return panel.dispose()
    this.openPanel(panel, state && typeof state === 'object' && 'where' in state && state.where === 'window' ? 'window' : 'editor')
  }

  private openPanel(panel: WebviewPanel, where: Place) {
    this.panel = panel
    this.where = where
    panel.iconPath = Uri.joinPath(this.context.extensionUri, 'media', 'icon.png')
    panel.onDidDispose(() => {
      if (this.panel !== panel) return
      this.panel = undefined
      this.where = 'side'
      this.detach?.()
      this.showSide()
    })
    this.detach?.()
    this.showSide()
    this.attach(panelHost(panel))
  }

  resolveWebviewView(view: WebviewView) {
    if (this.disposed || !workspace.isTrusted) return
    this.side = view
    this.attention.forget()
    view.onDidDispose(() => {
      if (this.side !== view) return
      this.side = undefined
      this.notice?.dispose()
      if (!this.panel) this.detach?.()
    })
    this.showSide()
    if (this.panel) this.queue.schedule()
  }

  private showSide() {
    this.notice?.dispose()
    if (!this.side || this.disposed || !workspace.isTrusted) return
    if (!this.panel) return this.attach(sideHost(this.side))
    const panel = this.panel
    this.notice = placeholder(this.side, this.dist, () => {
      if (this.panel === panel) void this.place('side')
    })
  }

  private get dist() { return Uri.joinPath(this.context.extensionUri, 'dist', 'webview') }

  private attach(view: ChatHost) {
    this.detach?.()
    this.restore()
    this.ready = false
    this.view = view
    this.focused(false)
    this.visibility(view.visible)
    const web = view.webview
    const dist = this.dist
    const nonce = randomBytes(24).toString('base64')
    let diagram: Promise<string> | undefined
    web.options = { enableScripts: true, localResourceRoots: [dist] }
    const settings = workspace.onDidChangeConfiguration(event => {
      if (event.affectsConfiguration('agentAccounts.chat.enterToSend')) this.ui.settings(this.where)
      if (event.affectsConfiguration('agentAccounts.chat.attachOpenFile')) this.editorChanged()
    })
    const focus = window.onDidChangeWindowState(() => this.queue.schedule())
    const listener = web.onDidReceiveMessage((m: unknown) => {
      if (this.view !== view) return
      if (!workspace.isTrusted || !validate(m)) {
        if (!workspace.isTrusted) this.revoke()
        // Even a rejected message must release the draft lock for a known tab.
        if (m && typeof m === 'object' && 'type' in m && (m.type === 'prompt' || m.type === 'enqueue' || m.type === 'interject') &&
            'tab' in m && typeof m.tab === 'string') {
          void web.postMessage({ type: 'submitted', tab: m.tab, accepted: false })
        }
        return
      }
      if (m.type === 'focus') return this.focused(view.visible && this.panel?.active !== false && m.focused)
      if (m.type === 'ready') {
        for (const c of this.entries.values()) c.viewing = undefined
        this.ready = true
        this.editor = ''
        this.send()
        this.ui.settings(this.where)
        this.flushDrafts()
        this.flushSelection()
        this.plans.resend()
        return
      }
      if (m.type === 'new') return void this.open(undefined, this.entries.get(this.active)?.cwd)
      if (m.type === 'diagram:load') {
        if (!this.ready) return
        diagram ??= diagramAsset(dist, nonce)
        const { request } = m
        return void diagram.then(data => {
          if (this.view === view && this.ready && workspace.isTrusted) {
            void web.postMessage({ type: 'diagram:asset', request, data } satisfies HostMessage)
          }
        })
      }
      if (!('tab' in m)) return
      if (m.type === 'compose') {
        if (!this.entries.has(m.tab)) return
        const attachments = m.attachments ?? this.drafts.get(m.tab)?.attachments
        if (m.text || attachments?.length) this.drafts.set(m.tab, { text: m.text, remind: m.remind, attachments })
        else this.drafts.delete(m.tab)
        return
      }
      if (m.type === 'close') return void this.remove(m.tab)
      if (m.type === 'select') {
        if (this.entries.has(m.tab)) { this.active = m.tab; this.save(); this.queue.schedule(); this.editorChanged() }
        return
      }
      // Other actions carry a segment handle, never an ACP id or account.
      const c = [...this.entries.values()].find(c => c.all.some(part => part.id === m.tab) ||
        (!c.current && c.id === m.tab))
      const part = c?.all.find(p => p.id === m.tab)
      const primary = c && (c.current?.id ?? c.id) === m.tab
      if (m.type === 'prompt' || m.type === 'enqueue' || m.type === 'interject') {
        if (!c || !part || !primary || c.archived || !this.valid(c, part) || c.switching || c.submitting || this.writers.size) {
          if (c && this.writers.size) { c.warnWriter(); this.queue.schedule() }
          return void web.postMessage({ type: 'submitted', tab: m.tab, accepted: false })
        }
        c.warning = undefined
        c.submitting = !!m.attachments
        this.followUps.reset(c)
        const draft = this.drafts.get(c.id)
        return void this.ui.submit(part.session, m, () => this.valid(c, part) && c.current === part &&
          !this.writers.size && !c.switching).then(accepted => {
          if (accepted && this.drafts.get(c.id) === draft) this.drafts.delete(c.id)
        }).finally(() => { c.submitting = false; this.followUps.deliver(c) })
      }
      if (!c || c.id !== this.active || !this.valid(c)) return
      if (m.type === 'place') return void this.place(m.where)
      if (m.type === 'switch' && primary && !c.viewing) {
        const account = this.account(m.account)
        if (account) void this.switch(c, account)
        return
      }
      if (!part || part === c.switching) return
      const { account, session } = part
      const job = c.jobs.find(j => j === part)
      if (m.type === 'back') {
        if (c.viewing === part.id) c.viewing = undefined
        return
      }
      if (m.type === 'openJob' || m.type === 'openSegment') {
        if (!!job !== (m.type === 'openJob')) return
        c.viewing = job?.id
        if (part.load) {
          const load = part.load
          part.load = undefined
          void this.start(c, part, load).then(() => this.stop(part))
        }
        return
      }
      if (m.type === 'image') {
        // An archived segment or completed worker may still be displayed after
        // its transport stops. Authorize the visible transcript, not the process.
        const fingerprint = owner(account)
        return void this.ui.image(m, session, () => this.view === view && this.ready &&
          this.active === c.id && c.viewing === job?.id && this.valid(c) &&
          (job ? c.jobs.includes(job) : c.segments.includes(part)) &&
          this.available().some(a => owner(a) === fingerprint))
      }
      if (m.type === 'openPlan') return this.plans.open(part.id, session, m.id)
      if (m.type === 'bookmark') return this.bookmarks.set(account, session, Number(m.id), m.on)
      if (m.type === 'expand') {
        if (!this.panel) void commands.executeCommand('workbench.action.toggleMaximizedAuxiliaryBar')
        return
      }
      if (m.type === 'openDiff' || m.type === 'openOutput' || m.type === 'openImage' || m.type === 'openAttachment' || m.type === 'link' || m.type === 'paths' || m.type === 'copy' || m.type === 'insert') {
        return void this.ui.receive(m, session)
      }
      if (!this.valid(c, part) || (!primary && !job)) return
      if (m.type === 'cancel') {
        if (!job) return void session.cancel()
        if (job.live && !job.outcome) {
          job.outcome = 'cancelled'
          void this.stop(job)
          this.queue.schedule()
        }
        return
      }
      if (m.type === 'comment' || m.type === 'uncomment') return this.plans.change(m)
      if ((m.type === 'permission' || m.type === 'answer' || m.type === 'redirect' || m.type === 'review') && c.viewing !== job?.id) return
      if (m.type === 'redirect') {
        const text = [this.plans.feedback(part.id, m.id), m.text.trim()].filter(Boolean).join('\n\n')
        return text ? void session.redirect(m.id, text) : undefined
      }
      if (m.type === 'answer') return session.answer(m.id, m.answers)
      if (m.type === 'review') return void this.review(part, m.id).catch(() => window.showWarningMessage(l10n.t('Could not open the change.')))
      const chosen = m.type === 'permission' ? session.model.items[Number(m.id)] : undefined
      if (m.type === 'permission' && chosen?.kind === 'permission' && chosen.reviewing) {
        const kind = chosen.options[m.option]?.kind
        // A rule for later requests cannot depend on an edit.
        if (kind === 'allow_once') return void this.decide(part, m.id, true)
        if (kind === 'allow_always') return
      }
      if (m.type === 'permission') return void session.choose(m.id, m.option, async () => {
        const allow = l10n.t('Always allow')
        const warning = l10n.t('The CLI may remember this permission for the current session or change the rules for future sessions. Continue?')
        return await window.showWarningMessage(warning, { modal: true }, allow) === allow &&
          this.active === c.id && c.viewing === job?.id && this.valid(c, part)
      })
      if (job || c.switching) return
      if (m.type === 'map' || m.type === 'task') return void this.agents(c, part, m)
      if (c.archived) return
      if (m.type === 'plugins' || m.type === 'plugin' || m.type === 'marketplace') {
        return this.plugins.receive(m, account, session.cwd, session.createdAt)
      }
      switch (m.type) {
        case 'switch': return
        case 'unqueue': return void session.unqueue(m.id, m.now)
        case 'continue': return this.followUps.schedule(c, m.on)
        case 'nudge':
          this.followUps.reset(c)
          return void session.nudge()
        case 'report':
          c.report = m.on
          if (!m.on) c.results = []
          void this.context.globalState.update(reportKey, m.on)
          return this.queue.schedule()
        case 'steer': return void this.agents(c, part, m)
        case 'createTask':
          if (!c.propose({ title: '', task: '' })) c.warning = l10n.t('At most 8 tasks can be pending.')
          return this.queue.schedule()
        case 'runTask': return void this.run(c, m)
        case 'rejectTask': c.pending.delete(m.id); c.authors.delete(m.id); return this.queue.schedule()
        case 'newSession': return void this.open(account.id, session.cwd)
        case 'fork': return void this.fork(part, Number(m.id))
        case 'rewind': return void this.rewind(c, part, Number(m.id), m.fork)
        case 'restart': return void this.restart(c)
        case 'attach': return void this.ui.pick(session).then(attachments => {
          if (attachments.length && this.valid(c)) this.returnDraft(c.id, { text: '', attachments })
        })
        case 'browse':
          c.browser = true
          // The CLI takes the browser only when it opens a conversation.
          return session.browser ? undefined : void this.restart(c)
        case 'cloud': return account.provider === 'claude' ? this.terminal(account.id, { cwd: session.cwd }) : undefined
        case 'write': return void this.write(c, m.text, m.dictate)
        case 'login': case 'resume': return void this.terminalAction(m.type)
        case 'setOption': return void session.configure(m)
        case 'setMode': return void session.configure(m, async choice => {
          const allow = l10n.t('Change mode')
          const warning = l10n.t('Switch {0} to {1}? The CLI may approve actions or edit files without asking.',
            display(account.label), display(choice.name))
          return await window.showWarningMessage(warning, { modal: true }, allow) === allow &&
            this.view === view && this.active === c.id && c.current === part && !c.viewing &&
            !c.archived && !c.switching && this.valid(c, part)
        })
        default: {
          const matching = () => [...this.entries.values()].flatMap(other => other.all.filter(p =>
            owner(p.account) === owner(account) && p.session.cwd === session.cwd).map(p => ({
            other, part: p, id: p.session.sessionId ?? p.load
          })))
          const saved = () => matching().flatMap(p => p.id ? [p.id] : [])
          // Recheck every tab after confirmation, including tasks and parts waiting to load.
          const open = (id: string) => [...this.entries.values()].some(other => other.all.some(p => p.session.sessionId === id || p.load === id))
          const load = (id: string) => {
            const existing = matching().find(p => p.id === id)
            if (existing) {
              const { other, part } = existing
              this.active = other.id
              this.marks.read(account, id)
              this.refresh()
              // An earlier segment or a task is only a part of its conversation.
              if (part !== other.current) void this.view?.webview.postMessage({ type: 'reveal', tab: other.id, part: part.id })
            }
            else this.add(account, session.cwd, randomUUID(), id)
          }
          return void this.ui.receive(m, session, { account, marks: this.marks, saved, open, load })
        }
      }
    })
    const visibility = view.onDidChangeVisibility(() => {
      if (this.view !== view) return
      this.visibility(view.visible)
      if (this.panel && !this.panel.active) this.focused(false)
      this.flushSelection()
      this.queue.schedule()
    })
    this.detach = () => {
      visibility.dispose()
      focus.dispose()
      settings.dispose()
      listener.dispose()
      this.visibility(false)
      this.ready = false
      this.view = undefined
      this.detach = undefined
    }
    const resource = (name: string) => web.asWebviewUri(Uri.joinPath(dist, name))
    web.html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${web.cspSource} 'nonce-${nonce}'; font-src ${web.cspSource}; img-src ${web.cspSource} data:; frame-src blob:; script-src 'nonce-${nonce}'">
<link rel="stylesheet" href="${resource('chat.css')}"></head>
<body><script nonce="${nonce}" src="${resource('chat.js')}"></script></body></html>`
  }

  private save() {
    if (!this.restored || this.disposed) return
    this.tabs.save([...this.entries.values()].flatMap(c => c.records()), this.active)
  }

  private send(batch?: Map<string, Set<number>>) {
    this.save()
    if (!workspace.isTrusted) return this.revoke()
    const entries = [...this.entries.values()]
    this.transcripts.fire(entries.flatMap(c => [...c.segments, ...c.jobs]))
    if (!this.ready || !this.view) return
    const roots = folders()
    const catalogs = this.catalogs.all
    const tabs = entries.map(c => {
      const part = c.current
      const limit = part && this.limits.limited(part.account.id)
      return c.project(this.accountChoices(c), !!this.writers.size, { catalogs, issue: part && this.issue(part.account, issue(part)),
        near: part && !limit ? this.limits.near(part.account.id) : undefined,
        limitEnds: part?.session.quota && part.session.status === 'idle' ? limit?.until : undefined })
    })
    for (const c of entries) if (this.looking(c)) c.unread = false
    this.editorChanged()
    if (this.side) this.attention.badge(this.side, entries, c => this.looking(c))
    const patches = entries.flatMap(c => [...c.segments, ...c.jobs]).flatMap(({ id: tab, session }) => {
      const changes = batch?.get(tab)
      if (batch && !changes) return []
      const all = session.model.items
      const items = changes ? [...changes].map(i => all[i]) : all
      return [{ tab, items: items.map(item => project(item, session.cwd, roots)) }]
    })
    const payload = { tabs, patches, active: this.active }
    const message: HostMessage = batch ? { type: 'patch', ...payload } : { type: 'snapshot', ...payload, strings: chatStrings() }
    void this.view.webview.postMessage(message)
  }

  private stop(part: Segment) {
    if (part.closing) return part.closing
    const task = part.closing = Promise.resolve().then(() => part.session.dispose())
    this.closing.set(task, part.account.id)
    void task.finally(() => {
      this.plans.closed(part.id)
      this.closing.delete(task)
      this.activity.fire()
    })
    return task
  }

  private async remove(id: string) {
    const c = this.entries.get(id)
    if (!c) return
    this.entries.delete(id)
    this.drafts.delete(id)
    this.followUps.close(c)
    const tasks = c.all.map(p => this.stop(p))
    this.activity.fire()
    if (this.active === id) this.active = [...this.entries.keys()].at(-1) ?? ''
    if (this.selection?.tab === id) this.selection = undefined
    if (!this.disposed) { this.save(); this.queue.schedule() }
    await Promise.all(tasks)
  }

  async closeAccount(account: string) {
    this.removed.add(account)
    for (const a of this.accounts()) if (a.id === account) { this.choices.delete(owner(a)); this.bookmarks.forget(a); this.marks.forget(a) }
    for (const c of this.entries.values()) {
      const matches = (p: Segment) => p.account.id === account
      for (const part of c.all.filter(matches)) void this.stop(part)
      if (c.switching && matches(c.switching)) c.switching = undefined
      if (c.current && matches(c.current)) { c.archived = true; c.pending.clear(); this.followUps.close(c) }
      c.jobs = c.jobs.filter(p => !matches(p))
      if (!c.jobs.some(j => j.id === c.viewing)) c.viewing = undefined
      c.segments = c.segments.filter(p => !matches(p))
      if (!c.segments.length && !c.jobs.length) void this.remove(c.id)
    }
    this.send()
    await Promise.all([this.plugins.close(account), ...[...this.closing].filter(([, id]) => id === account).map(([task]) => task)])
    // The account store also excludes removals in progress. A later filesystem
    // failure may leave the account available for a new, explicit launch.
    this.removed.delete(account)
  }

  private revoke() {
    this.restored = false
    this.clear()
  }

  private clear() {
    this.queue.dispose()
    for (const id of this.entries.keys()) void this.remove(id)
  }

  async dispose() {
    if (!this.disposed) { this.save(); this.ui.dispose(); this.scratch.dispose(); this.plugins.dispose(); this.plans.dispose(); this.terminals.dispose() }
    this.activity.dispose()
    this.turns.dispose()
    this.transcripts.dispose()
    this.disposed = true
    this.notice?.dispose()
    this.detach?.()
    this.clear()
    await Promise.all(this.closing.keys())
  }
}
