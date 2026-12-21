exports.run = async ({ vscode, until, command }) => {
  const contents = () => vscode.workspace.textDocuments.filter(doc => doc.uri.scheme === 'agent-accounts-diff')
    .map(doc => doc.getText())
  await until(() => contents().includes('return Math.floor(ms / 60000)\n') &&
    contents().includes('const minutes = Math.ceil(ms / 60000)\nreturn Math.max(0, minutes)\n'), 'Sai hai bản diff')
  const group = () => vscode.window.tabGroups.all.find(g => g.activeTab?.input instanceof vscode.TabInputTextDiff)
  await until(() => group()?.viewColumn === vscode.ViewColumn.One, 'Diff che panel chat')
  await vscode.window.tabGroups.close(group().activeTab)
  const sample = vscode.workspace.textDocuments.find(doc => doc.fileName.endsWith('/sample.txt'))
  await vscode.window.showTextDocument(sample, vscode.ViewColumn.One)
  await command('undo')
  await until(() => sample.getText() === 'first\nsecond\nthird', 'Không hoàn tác được thao tác chèn mã')
  await command('workbench.action.focusSecondEditorGroup')
}
