import { excerpt } from '../preview'
import { route } from '../commands'
import { randomUUID } from 'node:crypto'
import { realpath } from 'node:fs/promises'
import { basename, dirname } from 'node:path'
import { commands, env, l10n, RelativePattern, Uri, ViewColumn, window, workspace, type Range } from 'vscode'
import type { Account } from '../../core/types'
import type { SessionMarks } from '../sessionMarks'
import { openLink } from '../../core/openLink'
import { inside, outsidePath, safePath, viaFolder } from '../../core/safePath'
import { display, project } from '../patch'
import type { Attachment, FileAttachment, HostMessage, UiMessage } from '../protocol'
import type { Session } from '../session'
import { folders } from '../workspace'
import { Diffs } from './diff'
import type { Edit } from '../changes'
import { excludePattern, file, lineRange, prepare, searchPattern } from './files'
import { imageDataUrl, localImagePath } from './media'
import { Viewer } from './viewer'
import type { AgentMessage, ImageRequest, Place } from './protocol'

const imageAttachment = /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/

function canSuggest({ path }: FileAttachment) {
  return path.length <= 4096 && display(path) === path && !/[:\\\p{Cc}]/u.test(path)
}

type History = {
  account: Account; marks: SessionMarks
  saved: () => string[]; open: (id: string) => boolean; load: (id: string) => void
}
type HistoryRecord = { sessionId: string; title: string }

export class ChatUi {
  private readonly diffs = new Diffs()
  private readonly viewer = new Viewer()
  private readonly searches = new WeakMap<Session, { query: string; exclude: string; at: number; complete: boolean; files: FileAttachment[] }>()
  /** Files outside the project that the user picked, by their key. */
  private readonly picked = new Map<string, string>()
  /** Files outside the open folders that the user agreed to open. */
  private readonly allowed = new Set<string>()
  private readonly history = new WeakMap<Session, Map<string, HistoryRecord>>()

  constructor(private readonly post: (message: HostMessage) => void) {}

  private currentEditor(cwd: string) {
    const local = (uri: Uri) => ['file', 'vscode-remote'].includes(uri.scheme) && inside(cwd, viaFolder(cwd, uri.fsPath))
    const editor = window.activeTextEditor ?? window.visibleTextEditors?.find(e => local(e.document.uri))
    return editor && local(editor.document.uri) ? editor : undefined
  }

  /** A place in the project as an attachment. The lines count only if the file on the disk is the same as in the editor. */
  place(cwd: string, uri: Uri, range?: Range): FileAttachment | undefined {
    // The Git extension opens files by the folder without its links.
    const path = viaFolder(cwd, uri.fsPath)
    if (!['file', 'vscode-remote'].includes(uri.scheme) || !inside(cwd, path)) return
    const local = file(cwd, path)
    if (!local.path || !canSuggest(local)) return
    const dirty = workspace.textDocuments?.some(doc => doc.isDirty && doc.uri.toString() === uri.toString())
    return { ...local, ...(range && !dirty && { range: lineRange(range) }) }
  }

  /** The file that the user looks at, with the selected lines. */
  openFile(cwd: string): FileAttachment | undefined {
    if (!workspace.getConfiguration('agentAccounts.chat').get('attachOpenFile', false)) return
    const editor = this.currentEditor(cwd)
    const place = editor && this.place(cwd, editor.document.uri, editor.selection.isEmpty ? undefined : editor.selection)
    return place && { ...place, open: true }
  }

  async openDiff(edit: Edit, position?: string) {
    if ('unclear' in edit) return this.diffs.open(edit.unclear, edit, position)
    const { session, id, index } = edit
    const item = session.model.items[Number(id)]
    if (item?.kind !== 'tool') return
    const visible = project(item, session.cwd)
    const entry = visible.kind === 'tool' && visible.diffs?.[index]
    const diff = entry && session.model.diffs.get(entry.diffId)
    if (diff) await this.diffs.open(diff, edit, position)
  }

  /** The change that a diff page shows. */
  editAt(uri: Uri) { return this.diffs.edit(uri) }

  settings(where: Place) {
    const config = workspace.getConfiguration('agentAccounts.chat')
    this.post({ type: 'settings', where, enterToSend: config.get('enterToSend', true) })
  }

  async submit(session: Session, m: { tab: string; type: 'prompt' | 'enqueue' | 'interject'; text: string; attachments?: Attachment[]; handoff?: string },
    current: () => boolean = () => true) {
    let accepted = false
    try {
      const attachments = m.attachments && await prepare(session.cwd, m.attachments, !!session.header.image, this.picked)
      if (current() && workspace.isTrusted && folders().includes(session.cwd) && !session.lifetime.signal.aborted) {
        // Commands can be withdrawn while the webview is resolving attachments.
        if (route(m.text, session.header.commands) !== 'prompt') {
          this.post({ type: 'submitted', tab: m.tab, accepted: false, unknownCommand: true })
          return
        }
        // Both entry points accept synchronously, but prompt resolves only at
        // end_turn. A stale status or a missing file must leave the draft intact.
        const text = m.handoff ? l10n.t('Selected context') + '\n' + excerpt(m.handoff) + '\n\n' + m.text : m.text
        accepted = m.type === 'prompt' ? session.send(text, attachments) :
          await session[m.type](text, attachments, { text: m.text, attachments: m.attachments?.filter(a => a.type !== 'file' || !a.open) })
      }
    } catch { void window.showWarningMessage(l10n.t('Could not send the prompt. Check the attached files and images.')) }
    this.post({ type: 'submitted', tab: m.tab, accepted })
    return accepted
  }

  /** An agent wrote the link, so the user sees where it leads before the file opens. */
  private async allow(path: string) {
    if (this.allowed.has(path)) return true
    const open = l10n.t('Open')
    if (await window.showWarningMessage(l10n.t('Open this file? It is outside the open folder.'), { modal: true, detail: path }, open) !== open) return false
    this.allowed.add(path)
    return true
  }

  /** Asks the user for files from the computer. Images go with the message, and the agent reads the other files itself. */
  async pick({ cwd, header }: Session): Promise<Attachment[]> {
    const title = l10n.t('Attach file')
    const uris = await window.showOpenDialog({ title, openLabel: l10n.t('Attach'), canSelectMany: true, defaultUri: Uri.file(cwd) })
    // One more than a message takes, so that the chat shows the limit.
    const files = await Promise.all((uris ?? []).slice(0, 17).map(async (uri): Promise<Attachment | undefined> => {
      const fsPath = viaFolder(cwd, uri.fsPath), path = await realpath(fsPath).catch(() => undefined)
      if (!path) return
      const src = header.image ? await imageDataUrl({ path }, dirname(path), () => true) : undefined
      const [, mimeType, data] = imageAttachment.exec(src ?? '') ?? []
      if (data) return { type: 'image', mimeType: mimeType as 'image/png', data }
      const local = file(cwd, fsPath)
      if (inside(cwd, fsPath) && canSuggest(local) && await safePath(fsPath, cwd, [])) return local
      const key = randomUUID()
      this.picked.set(key, path)
      return { type: 'file', path: basename(path).replace(/[:\\\p{Cc}]/gu, '_'), key }
    }))
    const found = files.filter(value => !!value)
    if (uris && found.length < Math.min(uris.length, 17)) void window.showWarningMessage(l10n.t('Could not open some of the files.'))
    return found
  }

  async image(m: ImageRequest, session: Session, current: () => boolean) {
    const { cwd, model } = session
    const { tab, request } = m
    if (!current()) return
    const id = 'id' in m ? Number(m.id) : undefined
    const path = 'path' in m ? localImagePath(m.path) : undefined
    const index = 'id' in m ? m.index : undefined
    const source = id === undefined ? path && { path } : model.image(id, index)
    const unchanged = () => id === undefined || model.image(id, index) === source
    const src = source ? await imageDataUrl(source, cwd, () => current() && unchanged()) : undefined
    if (current()) this.post({ type: 'image', tab, request, ...(src && unchanged() && { src }) })
  }

  private async manage(session: Session, key: string, { account, marks, open }: History) {
    const record = this.history.get(session)?.get(key)
    if (!record || session.status !== 'idle') return
    const { sessionId: id, title } = record
    const current = () => this.history.get(session)?.get(key) === record && workspace.isTrusted &&
      !session.lifetime.signal.aborted && session.status === 'idle'
    const { unread, archived, group } = marks.get(account, id)
    const rename = l10n.t('Rename…'), move = l10n.t('Move to group…'), remove = l10n.t('Delete…')
    const read = unread ? l10n.t('Mark as read') : l10n.t('Mark as unread')
    const archive = archived ? l10n.t('Unarchive') : l10n.t('Archive')
    const choices = [move, read, archive]
    if (session.canRename) choices.unshift(rename)
    if (session.canRemove && !open(id)) choices.push(remove)
    const action = await window.showQuickPick(choices, { title })
    if (!action || !choices.includes(action) || !current()) return
    if (action === rename) {
      const value = await window.showInputBox({ title: l10n.t('Rename conversation'), value: title.slice(0, 200),
        validateInput: s => !s.trim() || s.length > 200 ? l10n.t('Enter a title of up to 200 characters.') : undefined })
      if (!value?.trim() || value.length > 200 || !current()) return
      return session.rename(id, value.trim())
    }
    if (action === remove) {
      const confirm = l10n.t('Delete')
      const warning = l10n.t('Delete “{0}”? This cannot be undone.', title)
      if (await window.showWarningMessage(warning, { modal: true }, confirm) !== confirm || !current() || open(id)) return
      if (!await session.remove(id)) return
      marks.set(account, id)
    } else if (action === move) {
      const names = marks.groups(account)
      let value: string | undefined
      if (names.length) {
        const choice = await window.showQuickPick([...names.map(name => ({ label: name, name })),
          { label: l10n.t('Enter group name…'), name: undefined }], { title: move })
        if (!choice || !current()) return
        value = choice.name
      }
      value ??= await window.showInputBox({ title: l10n.t('Group name'), value: group ?? '',
        prompt: l10n.t('Leave empty to remove the conversation from its group.'),
        validateInput: s => s.length > 40 ? l10n.t('Enter up to 40 characters.') : undefined })
      if (value === undefined || value.length > 40 || !current()) return
      marks.set(account, id, { group: value.trim() })
    } else if (action === read) marks.set(account, id, { unread: !unread })
    else marks.set(account, id, { archived: !archived })
    return true
  }

  async receive(m: Exclude<UiMessage, ImageRequest | AgentMessage>, session: Session, history?: History) {
    const { cwd } = session
    const { tab } = m
    try {
      switch (m.type) {
        case 'files': {
          const query = m.query.toLowerCase().replace(/^\.\//, '')
          if (query.split('/').includes('..') || query.includes('\\')) {
            this.post({ type: 'files', tab, query: m.query, files: [] })
            break
          }
          const config = workspace.getConfiguration(undefined, Uri.file(cwd))
          const exclude = excludePattern(config.get('files.exclude', {}), config.get('search.exclude', {}))
          let cache = this.searches.get(session)
          if (!cache || cache.exclude !== exclude || Date.now() - cache.at > 5000 || !query.startsWith(cache.query) ||
              (!cache.complete && cache.query !== query) || query.slice(cache.query.length).includes('/')) {
            const pattern = new RelativePattern(cwd, searchPattern(query))
            const results = await workspace.findFiles(pattern, exclude, 100)
            if (session.lifetime.signal.aborted || !workspace.isTrusted) return
            const files = results.filter(uri => inside(cwd, uri.fsPath)).map(uri => file(cwd, uri.fsPath))
              .filter(canSuggest)
              // VS Code finds files in a different order each time.
              .sort((a, b) => a.path.length - b.path.length || a.path.localeCompare(b.path))
            cache = { query, exclude, at: Date.now(), complete: results.length < 100, files }
            this.searches.set(session, cache)
          }
          const files = cache.files.filter(f => f.path.toLowerCase().includes(query)).slice(0, 50)
          this.post({ type: 'files', tab, query: m.query, files })
          break
        }
        case 'manage': case 'history': {
          if (!history || (m.type === 'manage' && !await this.manage(session, m.id, history))) return
          // After a change the error must show. Otherwise the open sessions are still useful.
          const listed = await session.list().catch(error => { if (m.type === 'manage') throw error; return [] })
          if (session.lifetime.signal.aborted || !workspace.isTrusted) return
          const saved = history.saved()
          // Keep focus on the same row when the dialog refreshes.
          const previous = new Map<string, string>()
          if (m.type === 'manage') for (const [key, record] of this.history.get(session) ?? []) previous.set(record.sessionId, key)
          const keys = new Map<string, HistoryRecord>()
          const records = listed.length ? listed : saved.map(sessionId => ({ sessionId, title: '', updatedAt: null }))
          const entries = records.map(({ sessionId, title, updatedAt }, i) => {
            const id = previous.get(sessionId) ?? randomUUID()
            const name = display(excerpt(title || l10n.t('Conversation {0}', i + 1)))
            keys.set(id, { sessionId, title: name })
            const { unread, archived, group } = history.marks.get(history.account, sessionId)
            return { id, open: saved.includes(sessionId), title: name, unread, archived, group: group && display(excerpt(group)),
              updatedAt: updatedAt && Number.isFinite(Date.parse(updatedAt)) ? new Date(updatedAt).toISOString() : undefined }
          })
          this.history.set(session, keys)
          this.post({ type: 'history', tab, entries })
          break
        }
        case 'load': {
          const record = this.history.get(session)?.get(m.id)
          if (record && session.status === 'idle') history?.load(record.sessionId)
          break
        }
        case 'copy':
          await env.clipboard.writeText(m.text)
          void window.setStatusBarMessage(l10n.t('Copied.'), 2000)
          break
        case 'insert': {
          const editor = this.currentEditor(cwd)
          if (!editor || !await safePath(editor.document.uri.fsPath, cwd, []) || !workspace.isTrusted ||
              !await editor.edit(edit => edit.replace(editor.selection, m.text))) throw Error('editor')
          break
        }
        case 'openDiff': await this.openDiff({ session, id: m.id, index: m.index }); break
        case 'openOutput': {
          const item = session.model.items[Number(m.id)]
          const visible = item?.kind === 'tool' ? project(item, cwd) : undefined
          if (visible?.kind === 'tool') await this.diffs.show(l10n.t('Command output') + '.txt', '$ ' + visible.title + '\n\n' + (visible.output ?? ''))
          break
        }
        case 'openAttachment': {
          const path = this.picked.get(m.key)
          if (!path) throw Error('path')
          return void await commands.executeCommand('vscode.open', Uri.file(path), { viewColumn: ViewColumn.One })
        }
        case 'openImage': return await this.viewer.open(m.src, m.label)
        case 'paths': {
          const files = await Promise.all(m.paths.map(path => safePath(path, cwd, folders()).then(found => found ?? outsidePath(path)).catch(() => undefined)))
          if (workspace.isTrusted) this.post({ type: 'paths', tab, found: m.paths.filter((_, i) => files[i]) })
          break
        }
        case 'link': {
          if (!/^https?:\/\//i.test(m.value)) return await openLink(m.value, cwd, folders(), path => this.allow(path))
          const url = Uri.parse(m.value, true)
          const open = l10n.t('Open')
          if (await window.showWarningMessage(l10n.t('Open link {0}?', url.toString()), { modal: true }, open) === open) {
            await env.openExternal(url)
          }
        }
      }
    } catch {
      if (m.type === 'files') this.post({ type: 'files', tab, query: m.query, files: [] })
      if (m.type !== 'paths') void window.showWarningMessage(l10n.t('Could not complete this action in chat.'))
    }
  }

  dispose() {
    this.diffs.dispose()
    this.viewer.dispose()
  }
}
