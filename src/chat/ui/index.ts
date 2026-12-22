import { excerpt } from '../preview'
import { route } from '../commands'
import { randomUUID } from 'node:crypto'
import { env, l10n, RelativePattern, Uri, window, workspace } from 'vscode'
import { openLink } from '../../core/openLink'
import { inside, safePath } from '../../core/safePath'
import { display, project } from '../patch'
import type { Attachment, FileAttachment, HostMessage, UiMessage } from '../protocol'
import type { Session } from '../session'
import { folders } from '../workspace'
import { Diffs } from './diff'
import { excludePattern, file, prepare, searchPattern } from './files'
import { imageDataUrl, localImagePath } from './media'
import { Viewer } from './viewer'
import type { AgentMessage, ImageRequest } from './protocol'

function canSuggest({ path }: FileAttachment) {
  return path.length <= 4096 && display(path) === path && !/[:\\\p{Cc}]/u.test(path)
}

export class ChatUi {
  private readonly diffs = new Diffs()
  private readonly viewer = new Viewer()
  private readonly searches = new WeakMap<Session, { query: string; exclude: string; at: number; complete: boolean; files: FileAttachment[] }>()
  private readonly history = new WeakMap<Session, Map<string, string>>()

  constructor(private readonly post: (message: HostMessage) => void) {}

  private currentEditor(cwd: string) {
    const local = (uri: Uri) => ['file', 'vscode-remote'].includes(uri.scheme) && inside(cwd, uri.fsPath)
    const editor = window.activeTextEditor ?? window.visibleTextEditors.find(e => local(e.document.uri))
    return editor && local(editor.document.uri) ? editor : undefined
  }

  settings() {
    const config = workspace.getConfiguration('agentAccounts.chat')
    this.post({ type: 'settings', enterToSend: config.get('enterToSend', true) })
  }

  async submit(session: Session, m: { tab: string; type: 'prompt' | 'enqueue' | 'interject'; text: string; attachments?: Attachment[]; handoff?: string },
    current: () => boolean = () => true) {
    let accepted = false
    try {
      const attachments = m.attachments && await prepare(session.cwd, m.attachments, !!session.header.image)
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
          await session[m.type](text, attachments, { text: m.text, attachments: m.attachments })
      }
    } catch { void window.showWarningMessage(l10n.t('Could not send the prompt. Check the attached files and images.')) }
    this.post({ type: 'submitted', tab: m.tab, accepted })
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

  async receive(m: Exclude<UiMessage, ImageRequest | AgentMessage>, session: Session, saved: string[], load: (id: string) => void) {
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
            cache = { query, exclude, at: Date.now(), complete: results.length < 100, files }
            this.searches.set(session, cache)
          }
          const files = cache.files.filter(f => f.path.toLowerCase().includes(query)).slice(0, 50)
          this.post({ type: 'files', tab, query: m.query, files })
          break
        }
        case 'history': {
          const listed = await session.list().catch(() => [])
          if (session.lifetime.signal.aborted || !workspace.isTrusted) return
          const keys = new Map<string, string>()
          const records = listed.length ? listed : saved.map(sessionId => ({ sessionId, title: '', updatedAt: null }))
          const entries = records.map(({ sessionId, title, updatedAt }, i) => {
            const id = randomUUID()
            keys.set(id, sessionId)
            return { id, open: saved.includes(sessionId), title: display(title || l10n.t('Conversation {0}', i + 1)), updatedAt: updatedAt && Number.isFinite(Date.parse(updatedAt)) ? new Date(updatedAt).toISOString() : undefined }
          })
          this.history.set(session, keys)
          this.post({ type: 'history', tab, entries })
          break
        }
        case 'load': {
          const id = this.history.get(session)?.get(m.id)
          if (id && session.status === 'idle') load(id)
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
        case 'openDiff': {
          const item = session.model.items[Number(m.id)]
          if (item?.kind !== 'tool') return
          const visible = project(item, cwd)
          const entry = visible.kind === 'tool' && visible.diffs?.[m.index]
          const diff = entry && session.model.diffs.get(entry.diffId)
          if (diff) await this.diffs.open(diff)
          break
        }
        case 'openOutput': {
          const item = session.model.items[Number(m.id)]
          const visible = item?.kind === 'tool' ? project(item, cwd) : undefined
          if (visible?.kind === 'tool') await this.diffs.show(l10n.t('Command output') + '.txt', '$ ' + visible.title + '\n\n' + (visible.output ?? ''))
          break
        }
        case 'openImage': return await this.viewer.open(m.src, m.label)
        case 'paths': {
          const files = await Promise.all(m.paths.map(path => safePath(path, cwd, folders()).catch(() => undefined)))
          if (workspace.isTrusted) this.post({ type: 'paths', tab, found: m.paths.filter((_, i) => files[i]) })
          break
        }
        case 'link': {
          if (!/^https?:\/\//i.test(m.value)) return await openLink(m.value, cwd, folders())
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
