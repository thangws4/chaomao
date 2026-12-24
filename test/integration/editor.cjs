const vscode = require('vscode')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

/** Ways between the chat and the editor, in a real VS Code with a simulated agent. */
exports.run = async ({ until, command, interact }) => {
  const work = name => path.join(process.env.HOME, 'work', name)
  const ui = async (...steps) => {
    process.env.EDITOR_STEPS = JSON.stringify(steps)
    await interact('editor')
  }
  const say = text => [['type', text], ['click', 'footer .send:enabled']]
  const ready = ['check', '!!document.querySelector(".model:enabled") && !document.querySelector("footer .stop")', 'The chat is not ready']
  const input = text => ['check', 'document.querySelector("footer textarea").value ' + text, 'Wrong text in the message box']
  const tabs = () => vscode.window.tabGroups.all.flatMap(g => g.tabs)
  const review = () => tabs().find(t => t.input instanceof vscode.TabInputTextDiff && t.label.includes('(review)'))
  await vscode.workspace.getConfiguration('workbench').update('activityBar.location', 'default', true)
  await command('workbench.action.closeAllEditors')
  await ui(ready)

  // The open file stays out of the message until the user turns the setting on. Alt+K attaches the lines.
  const sample = await vscode.window.showTextDocument(vscode.Uri.file(work('sample.txt')), vscode.ViewColumn.One)
  await ui(['check', '!document.querySelector(".open-file")', 'The open file is shown without the setting'])
  await vscode.workspace.getConfiguration('agentAccounts.chat').update('attachOpenFile', true, true)
  await ui(['check', 'document.querySelector(".open-file")?.textContent === "sample.txt"', 'The open file is not shown'])
  sample.selection = new vscode.Selection(1, 0, 1, 6)
  await ui(['check', 'document.querySelector(".open-file")?.textContent.startsWith("sample.txt:2")', 'The selected line is not shown'],
    ['click', '.open-file'], ['check', 'document.querySelector(".open-file.off")?.ariaPressed === "false"', 'The open file cannot be left out'], ['shot', 'open-file-off'], ['click', '.open-file'])
  await command('agentAccounts.chat.sendSelection')
  await ui(['check', 'document.querySelector(".marks mark")?.textContent === "@sample.txt:2" && !document.querySelector(".chips .chip:not(.open-file)")', 'Alt+K did not attach the lines'],
    ['shot', 'selection'], ['type', ''], ['check', '!document.querySelector(".marks") && !document.querySelector(".chips .chip:not(.open-file)")', 'The lines stayed after their name'])

  // The user changes the proposed edit, takes it as it is, or refuses it.
  fs.writeFileSync(work('review.txt'), 'one\ntwo\nthree\n')
  await ui(...say('permission-edit'), ['click', '.request .review'])
  await until(() => review(), 'The review did not open')
  const { modified, original } = review().input
  const proposed = await vscode.workspace.openTextDocument(modified)
  assert.equal((await vscode.workspace.openTextDocument(original)).getText(), 'one\ntwo\nthree\n')
  assert.equal(proposed.getText(), 'one\n2\nmore\nthree\n')
  const change = new vscode.WorkspaceEdit()
  change.replace(modified, new vscode.Range(1, 0, 1, 1), 'TWO')
  assert.ok(await vscode.workspace.applyEdit(change))
  await ui(['shot', 'review'])
  await ui(['click', '.request [data-kind=allow_once]'], ready, ['check', 'document.querySelector("main article:last-child").innerText.includes("TWO")', 'The agent did not get the change of the user'])
  await until(() => !review(), 'The review stays open after the answer')
  assert.equal(fs.readFileSync(work('review.txt'), 'utf8'), 'one\ntwo\nthree\n')
  for (const [name, answer] of [['acceptEdit', 'allow_once'], ['rejectEdit', 'reject_once']]) {
    await ui(...say('permission-edit'), ['click', '.request .review'])
    await until(() => review()?.isActive, 'The review did not open again')
    await command('agentAccounts.chat.' + name)
    await until(() => !review(), name + ' did not close the review')
    await ui(ready, ['check', `!document.querySelector(".request") && document.querySelector("main article:last-child").innerText.includes("${answer === 'allow_once' ? 'allow' : 'reject'}")`, name + ' did not answer'])
  }
  // Closing the tab only ends the review.
  await ui(...say('permission-edit'), ['click', '.request .review'])
  await until(() => review()?.isActive, 'The review did not open the last time')
  await command('workbench.action.closeActiveEditor')
  await ui(['check', '!!document.querySelector(".request [data-kind=reject_once]:enabled")', 'Closing the review answered the request'], ['click', '.request [data-kind=reject_once]'], ready)

  // A long message in an editor tab.
  await ui(['type', 'Draft'], ['click', '#add-menu button:nth-child(3)'], input('=== ""'))
  await until(() => vscode.window.activeTextEditor?.document.getText() === 'Draft', 'The draft did not open in an editor')
  await vscode.window.activeTextEditor.edit(e => e.insert(new vscode.Position(0, 5), ' of a long message'))
  await command('agentAccounts.chat.useMessage')
  await ui(input('=== "Draft of a long message"'), ['type', ''])

  // A problem in the editor.
  const problems = vscode.languages.createDiagnosticCollection('test')
  const uri = vscode.Uri.file(work('sample.txt'))
  problems.set(uri, [new vscode.Diagnostic(new vscode.Range(1, 0, 1, 6), 'Second is not allowed', vscode.DiagnosticSeverity.Error)])
  await vscode.window.showTextDocument(uri, vscode.ViewColumn.One)
  const actions = await command('vscode.executeCodeActionProvider', uri, new vscode.Range(1, 0, 1, 6), vscode.CodeActionKind.QuickFix.value)
  const fix = actions.find(a => /^Fix with Claude/.test(a.title))
  assert.ok(fix && actions.some(a => a.title === 'Fix with an agent…'), 'Missing quick fix: ' + actions.map(a => a.title).join())
  await command(fix.command.command, ...fix.command.arguments)
  await ui(input('.includes("sample.txt:2 Second is not allowed")'), ['shot', 'fix'], ['type', ''])
  problems.dispose()

  // A notebook cell, and files with merge conflicts.
  const notebook = await vscode.workspace.openNotebookDocument('jupyter-notebook', new vscode.NotebookData([new vscode.NotebookCellData(vscode.NotebookCellKind.Code, 'print(41 + 1)', 'python')]))
  await vscode.window.showNotebookDocument(notebook, { viewColumn: vscode.ViewColumn.One })
  await command('agentAccounts.chat.addCell')
  await ui(input('.includes("print(41 + 1)")'), ['type', ''])
  await vscode.window.showNotebookDocument(notebook, { viewColumn: vscode.ViewColumn.One })
  await command('workbench.action.revertAndCloseActiveEditor')
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', ...args], { cwd: work('.'), stdio: 'ignore' })
  const commit = text => { fs.writeFileSync(work('clash.txt'), text); git('add', 'clash.txt'); git('commit', '-qm', text) }
  commit('base'); git('checkout', '-qb', 'other'); commit('theirs'); git('checkout', '-q', '-'); commit('ours')
  assert.throws(() => git('merge', 'other'))
  await command('agentAccounts.chat.resolveConflicts')
  await ui(input('.includes("- @clash.txt")'), ['check', 'document.querySelector(".marks mark")?.textContent === "@clash.txt"', 'The conflict is not attached'], ['type', ''])
  await command('workbench.action.closeAllEditors')

  // Formulas, background work and waiting messages.
  await ui(...say('ui-math'), ready, ['check', 'document.querySelectorAll("main article:last-child math").length === 3 && document.querySelector("main article:last-child mfrac").getBoundingClientRect().height > 12', 'The formulas are not shown'],
    ['check', 'document.querySelector("main article:last-child").innerText.includes("$5 or $10 in $HOME/$USER") && document.querySelector("main article:last-child").innerText.includes("$$\\\\frac{$$")', 'Text turned into a formula'], ['shot', 'math'])
  await ui(...say('ui-dock'), ['check', 'document.querySelectorAll(".background li").length === 3', 'The background work is missing'],
    ['type', 'Then update the changelog'], ['click', '.enqueue:not(.send-now)'], ['check', 'document.querySelectorAll(".queue li").length === 1', 'The first message does not wait'],
    ['type', 'And open a pull request with a summary of every change that you made'], ['click', '.enqueue:not(.send-now)'], ['check', 'document.querySelectorAll(".queue li").length === 2', 'The second message does not wait'],
    ['check', '[...document.querySelectorAll(".dock-list, .dock-list li")].every(e => e.scrollWidth <= e.clientWidth)', 'The lists are too wide'], ['shot', 'dock'],
    ['click', '.queue li:first-child .queue-now'], ['check', 'document.querySelectorAll("article.user").length > 2 && !document.querySelector(".queue") && !document.querySelector(".background")', 'The queue did not go on'], ready)

  // The chat moves without losing the draft.
  const chat = () => tabs().find(t => t.input instanceof vscode.TabInputWebview && t.input.viewType.endsWith('agentAccounts.chatPanel'))
  await ui(['type', 'Keep this draft'], ['click', '.more'], ['shot', 'menu'], ['click', '.more'])
  await command('agentAccounts.chat.openInEditor')
  await until(() => chat(), 'The chat did not open in an editor')
  await ui(input('=== "Keep this draft"'), ['type', 'Keep this draft too'], ['shot', 'place-editor'])
  const groups = vscode.window.tabGroups.all.length
  await command('agentAccounts.chat.openInWindow')
  await until(() => chat() && !vscode.window.tabGroups.all.find(g => g.viewColumn === 1)?.tabs.includes(chat()), 'The chat did not move to a window')
  console.log('groups', groups, vscode.window.tabGroups.all.length)
  await command('agentAccounts.chat.openInSideBar')
  await until(() => !chat(), 'The chat did not come back')
  await ui(input('=== "Keep this draft too"'), ready, ['type', ''])

  // A group in the session list.
  await ui(['click', '.history'], ['click', '.session-row .manage'], ['page', 'workbench'],
    ['check', 'document.querySelector(".quick-input-widget")?.innerText.includes("Move to group")', 'The session has no actions'], ['shot', 'manage'],
    ['insert', 'Move to group'], ['key', 'Enter'], ['check', 'document.querySelector(".quick-input-widget")?.innerText.includes("Leave empty")', 'No group name'], ['insert', 'Release'], ['key', 'Enter'],
    ['page', 'footer textarea'], ['check', 'document.querySelector(".session-list section")?.ariaLabel === "Release"', 'The session is not in its group'], ['shot', 'group'], ['click', '.sessions .toolbar button'])

  // The change list uses the icons of the Explorer.
  await command('agentAccounts.changes.focus')
  await ui(...say('ui-permission-diff'), ['click', '.request [data-kind=allow_once]'], ready, ['page', 'details .file-icon'],
    ['check', '(e => e.matches("span") && e.textContent.length > 0 && getComputedStyle(e).fontFamily.includes("icons-seti") && [...document.fonts].some(f => f.family.includes("icons-seti") && f.status === "loaded"))(document.querySelector("details .file-icon"))', 'Not the icon of the theme'], ['shot', 'icons'])
  // The arrows of the diff page go through the list, in one tab.
  await ui(...say('ui-permission-diff'), ['click', '.request [data-kind=allow_once]'], ready, ['page', 'details .file-icon'],
    ['check', 'document.querySelectorAll("details button").length > 1', 'The list needs two changes'], ['click', 'details button'])
  const place = () => vscode.window.tabGroups.activeTabGroup.activeTab?.label.match(/^(.+) \((\d+)\/(\d+)\)$/)
  await until(() => place()?.[2] === '1', 'The first change did not open')
  const open = tabs().length, last = place()[3]
  const arrow = name => ['click', '.editor-group-container.active .codicon-arrow-' + name]
  await ui(['page', 'workbench'], ['shot', 'arrows'], arrow('right'))
  await until(() => place()?.[2] === '2', 'The next change did not open')
  await ui(['page', 'workbench'], arrow('left'))
  await until(() => place()?.[2] === '1', 'The previous change did not open')
  await ui(['page', 'workbench'], arrow('left'))
  await until(() => place()?.[2] === last, 'The first change does not lead to the last one')
  assert.equal(tabs().length, open)

  // A commit from outside takes the change out of the list.
  git('add', '-A')
  git('commit', '-qm', 'all')
  await ui(['page', 'header .sky'], ['check', '!document.querySelector("details")', 'The committed changes are still listed'], ['shot', 'committed'], ['page', 'footer textarea'])

  // A cloud session belongs to the terminal of the CLI.
  await ui(['click', '.more'], ['click', '.cloud'])
  await until(() => vscode.window.terminals.length > 0, 'The cloud session did not open a terminal')
}
