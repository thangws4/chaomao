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

function canSuggest({ path }: FileAttachment) {
  return path.length <= 4096 && display(path) === path && !/[:\\\p{Cc}]/u.test(path)
}

export class ChatUi {
  private readonly diffs = new Diffs()
  private readonly searches = new WeakMap<Session, { query: string; exclude: string; at: number; complete: boolean; files: FileAttachment[] }>()
  private readonly history = new WeakMap<Session, Map<string, string>>()

  constructor(private readonly post: (message: HostMessage) => void) {}

  private currentEditor(cwd: string) {
    const local = (uri: Uri) => ['file', 'vscode-remote'].includes(uri.scheme) && inside(cwd, uri.fsPath)
    const editor = window.activeTextEditor ?? window.visibleTextEditors.find(e => local(e.document.uri))
    return editor && local(editor.document.uri) ? editor : undefined
  }

  editor(tab: string, cwd: string) {
    const editor = this.currentEditor(cwd)
    if (!editor || !workspace.getConfiguration('agentAccounts.chat').get('editorContext', true)) {
      this.post({ type: 'editor', tab })
      return
    }
    const value = file(cwd, editor.document.uri.fsPath)
    const { selection } = editor
    if (!selection.isEmpty) value.range = { start: selection.start.line + 1,
      end: selection.end.line + (selection.end.character ? 1 : 0) }
    this.post({ type: 'editor', tab, file: canSuggest(value) ? value : undefined })
  }

  settings() {
    const config = workspace.getConfiguration('agentAccounts.chat')
    this.post({ type: 'settings', enterToSend: config.get('enterToSend', true),
      editorContext: config.get('editorContext', true) })
  }

  async submit(session: Session, m: { tab: string; type: 'prompt' | 'enqueue'; text: string; attachments?: Attachment[] }) {
    let accepted = false
    let task: Promise<void> | undefined
    try {
      const attachments = m.attachments && await prepare(session.cwd, m.attachments, !!session.header.image)
      if (workspace.isTrusted && folders().includes(session.cwd) && !session.lifetime.signal.aborted) {
        // Both entry points accept synchronously, but prompt resolves only at
        // end_turn. A stale status or a missing file must leave the draft intact.
        const before = session.model.items.length
        const queued = session.hasQueuedPrompt
        task = Promise.resolve(session[m.type](m.text, attachments))
        accepted = m.type === 'enqueue' ? !queued && session.hasQueuedPrompt :
          session.model.items[before]?.kind === 'user'
      }
    } catch { void window.showWarningMessage(l10n.t('Không gửi được yêu cầu. Hãy kiểm tra tệp và ảnh đính kèm.')) }
    this.post({ type: 'submitted', tab: m.tab, accepted })
    await task
  }

  async receive(m: UiMessage, session: Session, saved: string[], load: (id: string) => void) {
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
            return { id, title: display(title || l10n.t('Phiên {0}', i + 1)), updatedAt: updatedAt && Number.isFinite(Date.parse(updatedAt)) ? new Date(updatedAt).toISOString() : undefined }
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
          void window.setStatusBarMessage(l10n.t('Đã sao chép mã.'), 2000)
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
        case 'link': {
          if (!/^https?:\/\//i.test(m.value)) return await openLink(m.value, cwd, folders())
          const url = Uri.parse(m.value, true)
          const open = l10n.t('Mở')
          if (await window.showWarningMessage(l10n.t('Mở liên kết {0}?', url.toString()), { modal: true }, open) === open) {
            await env.openExternal(url)
          }
        }
      }
    } catch {
      if (m.type === 'files') this.post({ type: 'files', tab, query: m.query, files: [] })
      void window.showWarningMessage(l10n.t('Không thực hiện được thao tác trong chat.'))
    }
  }

  dispose() { this.diffs.dispose() }
}
