import { randomUUID } from 'node:crypto'
import { env, l10n, RelativePattern, Uri, window, workspace } from 'vscode'
import { openLink } from '../../core/openLink'
import { inside, safePath } from '../../core/safePath'
import { display, project } from '../patch'
import type { Attachment, HostMessage, UiMessage } from '../protocol'
import type { Session } from '../session'
import { folders } from '../workspace'
import { Diffs } from './diff'
import { file, prepare } from './files'

export class ChatUi {
  private readonly diffs = new Diffs()
  private readonly history = new WeakMap<Session, Map<string, string>>()

  constructor(private readonly post: (message: HostMessage) => void) {}

  editor(tab: string, cwd: string) {
    const editor = window.activeTextEditor ?? window.visibleTextEditors.find(e => inside(cwd, e.document.uri.fsPath))
    if (!editor || !inside(cwd, editor.document.uri.fsPath) ||
        !workspace.getConfiguration('agentAccounts.chat').get('editorContext', true)) {
      this.post({ type: 'editor', tab })
      return
    }
    const value = file(cwd, editor.document.uri.fsPath)
    const { selection } = editor
    if (!selection.isEmpty) value.range = { start: selection.start.line + 1,
      end: selection.end.line + (selection.end.character ? 1 : 0) }
    this.post({ type: 'editor', tab, file: display(value.path) === value.path ? value : undefined })
  }

  settings() {
    const config = workspace.getConfiguration('agentAccounts.chat')
    this.post({ type: 'settings', enterToSend: config.get('enterToSend', true),
      editorContext: config.get('editorContext', true) })
  }

  async submit(session: Session, m: { type: 'prompt' | 'enqueue'; text: string; attachments?: Attachment[] }) {
    try {
      const attachments = m.attachments && await prepare(session.cwd, m.attachments, !!session.header.image)
      if (workspace.isTrusted && folders().includes(session.cwd) && !session.lifetime.signal.aborted) {
        await session[m.type](m.text, attachments)
      }
    } catch { void window.showWarningMessage(l10n.t('Không gửi được yêu cầu. Hãy kiểm tra tệp và ảnh đính kèm.')) }
  }

  async receive(m: UiMessage, session: Session, saved: string[], load: (id: string) => void) {
    const { cwd } = session
    const { tab } = m
    try {
      switch (m.type) {
        case 'files': {
          const results = await workspace.findFiles(new RelativePattern(cwd, '**/*'), undefined, 1000)
          const files = results.filter(uri => inside(cwd, uri.fsPath)).map(uri => file(cwd, uri.fsPath))
            .filter(f => f.path.toLowerCase().includes(m.query.toLowerCase()) && display(f.path) === f.path).slice(0, 50)
          this.post({ type: 'files', tab, query: m.query, files })
          break
        }
        case 'history': {
          const listed = await session.list().catch(() => [])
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
        case 'insert': {
          const editor = window.activeTextEditor ?? window.visibleTextEditors.find(e => inside(cwd, e.document.uri.fsPath))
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
    } catch { void window.showWarningMessage(l10n.t('Không thực hiện được thao tác trong chat.')) }
  }

  dispose() { this.diffs.dispose() }
}
