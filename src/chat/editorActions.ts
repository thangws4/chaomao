import { basename, join, relative, resolve, sep } from 'node:path'
import {
  CodeAction, CodeActionKind, commands, env, extensions, l10n, languages, NotebookRange, Range, Uri, window, workspace,
  type Diagnostic, type NotebookCell, type Position, type TestItem, type TestMessage
} from 'vscode'
import { exec } from '../core/exec'
import { inside, viaFolder } from '../core/safePath'
import type { ChatView } from './view'

/** Text for the message box, with the places that it is about. */
export interface Prefill { text: string; places?: { uri: Uri; range?: Range }[] }

// In the order of DiagnosticSeverity.
const severities = ['error', 'warning', 'information', 'hint']
const code = ({ code }: Diagnostic) => typeof code === 'object' ? code.value : code
const fence = (text: string, language = '') => {
  const marks = '`'.repeat(Math.max(3, ...[...text.matchAll(/`{3,}/g)].map(m => m[0].length + 1)))
  return marks + language + '\n' + text + '\n' + marks
}

/** The problems that VS Code shows for the project, as text for an agent. */
export function problems(cwd: string, path?: string) {
  const file = path === undefined ? undefined : viaFolder(cwd, resolve(cwd, path))
  if (file && !inside(cwd, file)) return JSON.stringify({ error: 'The file is outside the project.' })
  const all = languages.getDiagnostics().filter(([uri]) => ['file', 'vscode-remote'].includes(uri.scheme))
    .map(([uri, list]) => [viaFolder(cwd, uri.fsPath), list] as const)
    .filter(([place]) => inside(cwd, place) && (!file || inside(file, place))).flatMap(([place, list]) => list.map(d => ({
    file: relative(cwd, place).split(sep).join('/'), line: d.range.start.line + 1, severity: severities[d.severity],
    source: d.source, code: code(d), message: d.message.slice(0, 500) })))
    .sort((a, b) => severities.indexOf(a.severity) - severities.indexOf(b.severity))
  return JSON.stringify({ total: all.length, problems: all.slice(0, 100),
    note: 'VS Code reports problems only for files that an editor or a language server has checked.' })
}

function fixDiagnostics(uri: Uri, list: Diagnostic[]): Prefill {
  const row = (d: Diagnostic) => {
    const origin = [d.source, code(d)].filter(Boolean).join(' ')
    return '- ' + basename(uri.fsPath) + ':' + (d.range.start.line + 1) + ' ' + d.message.slice(0, 2000) + (origin && ' (' + origin + ')')
  }
  const range = list.map(d => d.range).reduce((a, b) => a.union(b))
  return { text: (list.length > 1 ? l10n.t('Fix these problems:') : l10n.t('Fix this problem:')) + '\n' +
    list.slice(0, 20).map(row).join('\n') + '\n', places: [{ uri, range }] }
}

function fixTest(value: { test?: TestItem; message?: TestMessage } | undefined): Prefill | undefined {
  const { test, message } = value ?? {}
  if (!message) return
  const content = typeof message.message === 'string' ? message.message : message.message.value
  const parts = [content, message.expectedOutput !== undefined && l10n.t('Expected:') + '\n' + message.expectedOutput,
    message.actualOutput !== undefined && l10n.t('Actual:') + '\n' + message.actualOutput].filter(Boolean).join('\n\n')
  const place = message.location ?? (test?.uri && { uri: test.uri, range: test.range })
  // Terminal colors are only noise for an agent.
  const plain = parts.replace(/\u001b\[[\d;]*m/g, '').slice(0, 20000)
  return { text: l10n.t('Fix this failing test: {0}', test?.label ?? '') + '\n\n' + fence(plain) + '\n', places: place ? [place] : [] }
}

function cell(value?: NotebookCell): Prefill | undefined {
  const notebook = window.activeNotebookEditor
  const target = value?.document ? value : notebook?.notebook.getCells(notebook.selection ?? new NotebookRange(0, 1))[0]
  if (!target) return
  return { text: l10n.t('Cell {0} of the notebook {1}:', target.index + 1, basename(target.notebook.uri.fsPath)) + '\n' +
    fence(target.document.getText(), target.document.languageId) + '\n', places: [{ uri: target.notebook.uri }] }
}

async function conflicts(folder: string): Promise<Prefill | undefined> {
  const git = (...args: string[]) => exec('git', args, { cwd: folder, env: { GIT_OPTIONAL_LOCKS: '0' }, timeoutMs: 5000 })
  const root = (await git('rev-parse', '--show-toplevel')).stdout.replace(/\r?\n$/, '')
  const { code, stdout } = await git('diff', '--name-only', '--diff-filter=U', '-z', '--no-relative')
  const files = code || !root ? [] : stdout.split('\0').filter(Boolean)
  if (!files.length) return
  return { text: l10n.t('Resolve the merge conflicts in these files. Keep what both sides intended, remove all conflict markers, and explain each decision briefly. Do not commit.') +
    '\n' + files.slice(0, 100).map(name => '- ' + name).join('\n') + '\n', places: files.slice(0, 10).map(name => ({ uri: Uri.file(join(root, name)) })) }
}

const speech = 'ms-vscode.vscode-speech'
/** VS Code can turn speech into text only in an editor, and only with Microsoft's extension. The speech stays on the computer. */
export async function dictate() {
  if (extensions.getExtension(speech)) return void commands.executeCommand('workbench.action.editorDictation.start')
  const show = l10n.t('Show extension')
  if (await window.showInformationMessage(l10n.t('To speak instead of typing, install the extension VS Code Speech from Microsoft.'), show) === show) {
    await commands.executeCommand('workbench.extensions.search', '@id:' + speech)
  }
}

/** The official way to install each CLI. Without an entry, the user gets the documentation. */
export function installCommand(provider: 'claude' | 'codex' | 'antigravity', shell: 'posix' | 'fish' | 'powershell' | 'cmd' | 'unknown') {
  if (shell === 'posix' || shell === 'fish') return {
    claude: 'curl -fsSL https://claude.ai/install.sh | bash', codex: 'curl -fsSL https://chatgpt.com/codex/install.sh | sh',
    antigravity: 'curl -fsSL https://antigravity.google/cli/install.sh | bash' }[provider]
  if (shell === 'powershell' && process.platform === 'win32') return {
    claude: 'irm https://claude.ai/install.ps1 | iex', codex: undefined, antigravity: 'irm https://antigravity.google/cli/install.ps1 | iex' }[provider]
}

/** Puts the command in a new terminal. The user reads it and starts it. */
export function offerInstall(command: string, name: string) {
  const terminal = window.createTerminal({ name: l10n.t('Install {0}', name) })
  terminal.show()
  terminal.sendText(command, false)
  void window.showInformationMessage(l10n.t('Press Enter in the terminal to install {0}. Then restart VS Code if it is not found.', name), l10n.t('Copy command'))
    .then(choice => { if (choice) void env.clipboard.writeText(command) })
}

/** Ways from the editor, the tests, notebooks and source control into the chat. */
export function editorActions(chat: ChatView) {
  const showFix = () => workspace.isTrusted && workspace.getConfiguration('agentAccounts.chat').get('showFixActions', true)
  const run = (name: string, read: (value: never, ...rest: never[]) => Prefill | undefined | Promise<Prefill | undefined>, empty?: string) =>
    commands.registerCommand('agentAccounts.chat.' + name, async (...args: unknown[]) => {
      const value = workspace.isTrusted ? await read(...args as [never]) : undefined
      if (value) return chat.prefill(value)
      if (empty) void window.showInformationMessage(empty)
    })
  const at = (position: Position | Range) => 'start' in position ? position : new Range(position, position)
  return [
    languages.registerCodeActionsProvider([{ scheme: 'file' }, { scheme: 'vscode-remote' }], {
      provideCodeActions(document, _, { diagnostics }) {
        if (!diagnostics.length || !showFix()) return []
        const action = (title: string, another: boolean) => {
          const fix = new CodeAction(title, CodeActionKind.QuickFix)
          fix.diagnostics = [...diagnostics]
          fix.command = { title, command: 'agentAccounts.chat.fix', arguments: [document.uri, diagnostics, another] }
          return fix
        }
        const name = chat.activeName
        return [...(name ? [action(l10n.t('Fix with {0}', name), false)] : []), action(l10n.t('Fix with an agent…'), true)]
      }
    }, { providedCodeActionKinds: [CodeActionKind.QuickFix] }),
    commands.registerCommand('agentAccounts.chat.fix', (uri?: Uri, diagnostics?: Diagnostic[], another?: boolean) => {
      const editor = window.activeTextEditor
      const target = uri ?? editor?.document.uri
      const list = diagnostics ?? (editor ? languages.getDiagnostics(editor.document.uri).filter(d => d.range.intersection(at(editor.selection))) : [])
      if (target && list.length && workspace.isTrusted) return chat.prefill(fixDiagnostics(target, list), another)
      void window.showInformationMessage(l10n.t('Put the cursor on a problem first.'))
    }),
    run('fixTest', fixTest), run('addCell', cell),
    run('resolveConflicts', () => conflicts(chat.folder ?? ''), l10n.t('No files with merge conflicts.')),
    commands.registerCommand('agentAccounts.chat.acceptEdit', (uri?: Uri) => chat.decideReview(true, uri)),
    commands.registerCommand('agentAccounts.chat.rejectEdit', (uri?: Uri) => chat.decideReview(false, uri)),
    commands.registerCommand('agentAccounts.chat.useMessage', (uri?: Uri) => chat.useMessage(uri))
  ]
}
