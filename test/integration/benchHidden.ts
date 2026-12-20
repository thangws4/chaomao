import * as vscode from 'vscode'
import { strict as assert } from 'node:assert'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import type { Account } from '../../src/core/types'
import { CodexAdapter } from '../../src/providers/codex/adapter'
import { SessionManager } from '../../src/terminalPanel/sessionManager'
import type { Pty, PtyHost } from '../../src/terminalPanel/ptyHost'

interface State {
  index: number
  ready: boolean
  lines: number
  marker: boolean
  alt: string
  modes: { bracketedPasteMode: boolean, mouseTrackingMode: string, applicationCursorKeysMode: boolean }
  paste: string
  shape: string
  blink: boolean
}

export async function hidden(panel: vscode.WebviewPanel, host: PtyHost, lines: number,
  rss: () => number, renderer: () => number, until: (check: () => boolean, stage: () => string) => Promise<void>, collect: () => void) {
  const web = panel.webview
  const home = process.env.HOME!
  const round = (n: number) => Math.round(n * 10) / 10
  writeFileSync(join(home, 'fill'), ('a'.repeat(78) + '\n').repeat(lines + 50))
  writeFileSync(join(home, 'burst'), `stty -echo
echo BEGIN-$1
read -r start
cat fill
echo FILLED
read -r go
cat data.txt
printf END-$1
read -r mode
printf '\\033[?1049h\\033[?2004h\\033[?1h\\033[?1002h\\033[5 q\\033[?12l\\033[2;30r\\033[10;4HEND-%d' "$1"
while read -r end; do
  if [ "$end" = return ]; then printf '\\033[?1049l'; break; fi
done
read -r done`)
  const account: Account = { id: 'test', label: 'Bench', isSystemDefault: true, provider: 'codex', createdAt: 0, order: 0 }
  const adapter = new CodexAdapter(() => assert.fail())
  const streams: { pty: Pty, bytes: number }[] = []
  adapter.launchArgs = () => ['/bin/bash', 'burst', String(streams.length)]
  const spawn = host.spawn.bind(host)
  host.spawn = (profile, options) => {
    const pty = spawn(profile, options)!
    const stream = { pty, bytes: 0 }
    streams.push(stream)
    pty.onData(data => { stream.bytes += data.length })
    return pty
  }
  const manager = new SessionManager(vscode.Uri.file(join(home, 'bench')), {
    account: () => account, header: () => ({ windows: [] }), focus() {}, refresh() {}, launch() {},
    collapsed: () => false, remember() {}
  }, host)
  let state: State | undefined
  let ready = 0, resized = 0
  const listener = web.onDidReceiveMessage(m => {
    if (m.index !== undefined) state = m
    if (m.type === 'ready') ready = performance.now()
    if (m.type === 'resize' && !resized) resized = performance.now()
  })
  async function inspect(index: number, check: (value: State) => boolean) {
    state = undefined
    for (let n = 0; n < 200; n++) {
      await web.postMessage({ type: 'inspect', index })
      await wait(50)
      const result = state as State | undefined
      if (result?.index === index && check(result)) return result
    }
    throw new Error('inspect ' + index + ' ' + JSON.stringify(state))
  }
  let base = 0, peak = 0
  let interval: NodeJS.Timeout | undefined
  try {
    manager.restore(panel, { ids: [], active: 0 })
    await until(() => !!ready, () => 'tabs')
    for (let i = 0; i < 5; i++) {
      assert.ok(await manager.open(account, adapter, true, '1.0.0'))
      await inspect(i, s => s.ready)
      if (!i) {
        await wait(1500)
        collect()
        base = renderer()
      }
      streams[i].pty.write('\r')
      await inspect(i, s => s.lines === lines)
    }
    await vscode.window.showTextDocument(await vscode.workspace.openTextDocument({ content: '' }), panel.viewColumn)
    await until(() => !panel.visible, () => 'hide')
    await wait(3500)
    const early = (renderer() - base) / 5
    await wait(11500)
    const perTab = (renderer() - base) / 5
    collect()
    const retained = (renderer() - base) / 5
    const before = rss()
    const sample = () => { peak = Math.max(peak, rss() - before) }
    interval = setInterval(sample, 250)
    const bytes = 20 * 1024 * 1024
    const expected = bytes + Math.floor(bytes / 81) + 5
    streams.forEach(s => { s.bytes = 0; s.pty.write('\r') })
    await until(() => streams.every(s => s.bytes >= expected), () => JSON.stringify(streams.map(s => s.bytes)))
    await wait(250)
    sample()
    clearInterval(interval)
    assert.ok(streams.every(s => s.bytes === expected))
    panel.reveal(panel.viewColumn)
    await until(() => panel.visible, () => 'show')
    for (let i = 4; i >= 0; i--) await inspect(i, s => s.marker && s.lines === lines)
    streams[0].pty.write('\r')
    const original = await inspect(0, s => s.alt === 'alternate')
    assert.deepEqual([original.marker, original.modes.bracketedPasteMode, original.modes.mouseTrackingMode,
      original.modes.applicationCursorKeysMode, original.paste], [true, true, 'drag', true, '\x1b[200~a\rb\x1b[201~'])
    assert.deepEqual([original.shape, original.blink], ['bar', false])
    ready = resized = 0
    web.html += '<!-- reload -->'
    await until(() => !!ready && resized > ready, () => 'replay')
    const ms = resized - ready
    assert.deepEqual(await inspect(0, s => s.marker), original)
    streams[0].pty.write('\rreturn\r')
    await inspect(0, s => s.alt === 'normal' && s.lines === lines && s.marker)
    console.log(JSON.stringify({ work: 'hidden', lines, retained: round(retained), early: round(early),
      perTab: round(perTab), peakHost: round(peak), replay: round(ms) }))
  } finally {
    clearInterval(interval)
    listener.dispose()
    host.spawn = spawn
    await manager.dispose()
  }
}
