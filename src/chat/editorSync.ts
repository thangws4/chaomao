import { isAbsolute, relative, resolve, sep } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { languages, TabInputCustom, TabInputNotebook, TabInputText, TabInputTextDiff, window, workspace, type Diagnostic, type TextDocument, type Uri } from 'vscode'
import { inside, viaFolder } from '../core/safePath'
import { record } from './agents/common'

// In the order of DiagnosticSeverity.
const severities = ['error', 'warning', 'information', 'hint']
export const code = ({ code }: Diagnostic) => typeof code === 'object' ? code.value : code
const local = (uri: Uri) => ['file', 'vscode-remote'].includes(uri.scheme)
// Windows ignores case, and a CLI can write other separators than VS Code.
const same = (a: string, b: string) => !relative(a, b)
const name = (cwd: string, file: string) => relative(cwd, file).split(sep).join('/')

function diagnostics(cwd: string) {
  return languages.getDiagnostics().filter(([uri]) => local(uri)).map(([uri, list]) => ({ file: viaFolder(cwd, uri.fsPath), list }))
    .filter(({ file }) => inside(cwd, file))
}

/** The problems that VS Code shows for the project, as text for an agent. */
export function problems(cwd: string, path?: string) {
  const file = path === undefined ? undefined : viaFolder(cwd, resolve(cwd, path))
  if (file && !inside(cwd, file)) return JSON.stringify({ error: 'The file is outside the project.' })
  const all = diagnostics(cwd).filter(d => !file || inside(file, d.file)).flatMap(({ file, list }) => list.map(d => ({
    file: name(cwd, file), line: d.range.start.line + 1, severity: severities[d.severity],
    source: d.source, code: code(d), message: d.message.slice(0, 500) })))
    .sort((a, b) => severities.indexOf(a.severity) - severities.indexOf(b.severity))
  return JSON.stringify({ total: all.length, problems: all.slice(0, 100),
    note: 'VS Code reports problems only for files that an editor or a language server has checked.' })
}

/** The files of the project that are open in the editor, as text for an agent. It gets no content. */
export function openFiles(cwd: string) {
  const files = window.tabGroups.all.flatMap(group => group.tabs.flatMap(tab => {
    const { input } = tab
    const uri = input instanceof TabInputTextDiff ? input.modified :
      input instanceof TabInputText || input instanceof TabInputNotebook || input instanceof TabInputCustom ? input.uri : undefined
    const file = uri && local(uri) ? viaFolder(cwd, uri.fsPath) : undefined
    return file && inside(cwd, file) ? [{ file: name(cwd, file), visible: tab.isActive, active: tab.isActive && group.isActive, unsaved: tab.isDirty }] : []
  }))
  files.sort((a, b) => Number(b.active) - Number(a.active) || Number(b.visible) - Number(a.visible))
  return JSON.stringify({ total: files.length, files: files.slice(0, 100) })
}

const enabled = (setting: string) => workspace.getConfiguration('agentAccounts.chat').get(setting, true)
const maxWait = 1500, quiet = 300, recent = 60_000

const saving = new Map<TextDocument, Promise<boolean>>()
/** VS Code answers false at once to a second save while the first one runs, so tools that run together share one. */
function saveOnce(document: TextDocument) {
  const save = saving.get(document) ?? Promise.resolve(document.save()).finally(() => saving.delete(document))
  saving.set(document, save)
  return save
}

/** Keeps Claude and the editor on the same version of a file. `editorHooks.ts` calls it from the adapter. */
export class EditorSync {
  /** The problems that Claude knows, or that were there before, in the files that it changed lately. */
  private readonly known = new Map<string, { at: number; problems: string[] }>()

  constructor(private readonly cwd: string) {}

  /** Runs before Claude reads or changes a file, and after it changed one. The context is for Claude. */
  async tool(value: unknown): Promise<{ context?: string }> {
    if (!record(value) || typeof value.path !== 'string' || !isAbsolute(value.path)) return {}
    const path = viaFolder(this.cwd, value.path)
    if (!inside(this.cwd, path)) return {}
    if (value.event === 'after') return { context: await this.added(path) }
    const context = await this.save(path)
    if (value.edits && enabled('reportProblems')) this.remember(path)
    return { context }
  }

  private async save(path: string) {
    const document = workspace.textDocuments.find(d => d.isDirty && local(d.uri) && same(viaFolder(this.cwd, d.uri.fsPath), path))
    if (!document) return
    // Saving can wait for a formatter, or for the user if the file on the disk is newer.
    const saved = enabled('autosave') && await Promise.race([saveOnce(document), sleep(3000, false, { ref: false })]).then(done => done, () => false)
    if (!saved) return 'The user has unsaved changes to ' + name(this.cwd, path) + ' in the editor. The file on the disk does not contain them.'
  }

  private list(path: string) {
    return diagnostics(this.cwd).filter(d => same(d.file, path)).flatMap(d => d.list).filter(d => d.severity < 2)
      // Lines move with an edit, so they do not tell which problem is new.
      .map(d => ({ d, key: [d.severity, d.source, code(d), d.message].join('\0') }))
  }

  private remember(path: string) {
    const entry = this.known.get(path)
    if (entry && Date.now() - entry.at < recent) entry.at = Date.now()
    else this.known.set(path, { at: Date.now(), problems: this.list(path).map(p => p.key) })
  }

  private async added(path: string) {
    if (!enabled('reportProblems')) return
    // Most language servers check only open files.
    if (workspace.textDocuments.some(d => local(d.uri) && same(viaFolder(this.cwd, d.uri.fsPath), path))) await this.checked(path)
    const rows: string[] = []
    // A slow check of an earlier edit can be over by now.
    for (const [file, entry] of this.known) {
      if (file !== path && Date.now() - entry.at > recent) { this.known.delete(file); continue }
      const before = [...entry.problems]
      for (const { d, key } of this.list(file)) {
        const at = before.indexOf(key)
        if (at >= 0) { before.splice(at, 1); continue }
        entry.problems.push(key)
        const origin = [d.source, code(d)].filter(Boolean).join(' ')
        rows.push('- ' + name(this.cwd, file) + ':' + (d.range.start.line + 1) + ' ' + severities[d.severity] + ' ' + d.message.slice(0, 500) + (origin && ' (' + origin + ')'))
      }
    }
    if (rows.length) return 'VS Code shows new problems after your edits:\n' + rows.slice(0, 20).join('\n') + (rows.length > 20 ? '\n… and ' + (rows.length - 20) + ' more' : '')
  }

  /** Waits until the language server has checked the file.
   * shortcut: a check without a change costs `maxWait`, learn how fast each language is when that is too slow. */
  private checked(path: string) {
    return new Promise<void>(resolve => {
      const end = Date.now() + maxWait
      const done = () => { listener.dispose(); resolve() }
      let timer = setTimeout(done, maxWait)
      const listener = languages.onDidChangeDiagnostics(({ uris }) => {
        if (!uris.some(uri => same(viaFolder(this.cwd, uri.fsPath), path))) return
        clearTimeout(timer)
        timer = setTimeout(done, Math.max(0, Math.min(quiet, end - Date.now())))
      })
    })
  }
}
