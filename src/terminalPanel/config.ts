import { workspace } from 'vscode'
import type { Preferences } from './protocol'

export function preferences(): Preferences {
  const terminal = workspace.getConfiguration('terminal.integrated')
  const settings = workspace.getConfiguration('agentAccounts.terminal')
  const editor = workspace.getConfiguration('editor')
  const keys = settings.get<unknown>('passthroughKeys')
  const style = terminal.get<string>('cursorStyle')
  const lines = settings.get<number>('scrollback') ?? terminal.get('scrollback', 1000)
  return {
    fontFamily: terminal.get<string>('fontFamily') || editor.get('fontFamily', 'monospace'),
    fontSize: terminal.get('fontSize', 14) || editor.get('fontSize', 14),
    minimumContrastRatio: Math.max(1, Math.min(21, terminal.get('minimumContrastRatio', 4.5))),
    lineHeight: Math.max(1, terminal.get('lineHeight', 1)),
    cursorStyle: style === 'line' ? 'bar' : style === 'underline' ? style : 'block',
    cursorBlink: terminal.get('cursorBlinking', false),
    scrollback: Math.min(50000, Math.max(0, Math.floor(lines))),
    accessibility: editor.get('accessibilitySupport', 'auto'),
    keys: Array.isArray(keys) && keys.every(key => typeof key === 'string') ? keys :
      ['ctrlcmd+p', 'ctrlcmd+shift+p', 'ctrlcmd+b', 'ctrlcmd+`', 'ctrlcmd+escape', 'ctrlcmd+w']
  }
}
