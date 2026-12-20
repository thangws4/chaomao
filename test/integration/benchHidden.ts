import * as vscode from 'vscode'
import { strict as assert } from 'node:assert'
import { setTimeout as wait } from 'node:timers/promises'
import { OutputFlow } from '../../src/terminalPanel/flow'
import { terminalEnv, type PtyHost } from '../../src/terminalPanel/ptyHost'

interface State {
  lines: number
  marker: boolean
  alt: string
  modes: { bracketedPasteMode: boolean, mouseTrackingMode: string, applicationCursorKeysMode: boolean }
  paste: string
}

export async function hidden(panel: vscode.WebviewPanel, host: PtyHost, lines: number,
  rss: () => number, renderer: () => number, until: (check: () => boolean, stage: () => string) => Promise<void>, collect: () => void) {
  const web = panel.webview
  let count = 0, loaded = false, replay = 0
  let states: State[] | undefined
  const streams: { flow: OutputFlow, bytes: number, kill(): void, write(text: string): void }[] = []
  const send = (action: string, index = 0, data?: ArrayBuffer) =>
    web.postMessage({ type: 'hidden', action, index, lines, data })
  const listener = web.onDidReceiveMessage(m => {
    if (m.count) count = m.count
    if (m.units) {
      if (replay) replay -= m.units
      else streams[m.index].flow.ack(m.units)
    }
    if (m.states) states = m.states
    if (m.loaded) loaded = true
  })
  const inspect = async () => {
    states = undefined
    await send('inspect')
    await until(() => !!states, () => 'inspect')
    return states! as State[]
  }
  const home = process.env.HOME!
  const encoder = new TextEncoder()
  const idle = () => streams.every(s => !s.flow.backlog)
  const round = (n: number) => Math.round(n * 10) / 10
  let peak = 0
  let interval: NodeJS.Timeout | undefined
  try {
    await send('add')
    await until(() => count === 1, () => 'empty')
    await wait(1500)
    collect()
    const base = renderer()
    for (let i = 1; i < 5; i++) await send('add')
    await until(() => count === 5, () => 'five')
    const fill = ('a'.repeat(78) + '\r\n').repeat(lines + 50)
    const bytes = 20 * 1024 * 1024
    const expected = bytes + Math.floor(bytes / 81) + 5 // cat + CR per LF + END-i
    for (let index = 0; index < 5; index++) {
      const pty = host.spawn({ file: '/bin/bash', args: ['--noprofile', '--norc', '-c',
        `stty -echo; echo READY; read -r go; cat data.txt; printf END-${index}; read -r mode; printf '\\033[?1049h\\033[?2004h\\033[?1h\\033[?1002hEND-${index}'; read -r end`] },
      { cols: 98, rows: 49, cwd: home, env: terminalEnv({}) })!
      const flow = new OutputFlow(pty, data => { void send('write', index, encoder.encode(data).buffer) }, 98, 49, lines)
      const stream = { flow, bytes: 0, kill: () => pty.kill(), write: (text: string) => pty.write(text) }
      streams.push(stream)
      pty.onData(data => { stream.bytes += data.length; flow.push(data) })
      await until(() => stream.bytes === 7 && idle(), () => 'shell')
      for (let offset = 0; offset < fill.length; offset += 32768) {
        flow.push(fill.slice(offset, offset + 32768))
        if (flow.backlog > 131072) await until(idle, () => 'fill')
      }
      await until(idle, () => 'fill end')
    }
    assert.ok((await inspect()).every(state => state.lines === lines))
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
    streams.forEach(s => s.write('\r'))
    await until(() => streams.every(s => s.bytes >= 7 + expected) && idle(),
      () => JSON.stringify(streams.map(s => [s.bytes, s.flow.backlog])))
    sample()
    clearInterval(interval)
    assert.ok(streams.every(s => s.bytes === 7 + expected))
    panel.reveal(panel.viewColumn)
    await until(() => panel.visible, () => 'show')
    const visible = await inspect()
    assert.equal(visible.length, 5)
    assert.ok(visible.every(state => state.marker && state.lines === lines))
    const first = streams[0]
    first.write('\r')
    await until(() => first.bytes > 7 + expected && idle(), () => 'modes')
    const original = (await inspect())[0]
    assert.deepEqual([original.alt, original.marker, original.modes.bracketedPasteMode, original.modes.mouseTrackingMode,
      original.modes.applicationCursorKeysMode, original.paste], ['alternate', true, true, 'drag', true, '\x1b[200~a\rb\x1b[201~'])
    count = 0
    web.html = web.html + '<!-- reload -->'
    await until(() => loaded, () => 'reload')
    const t = performance.now()
    await send('add')
    await until(() => count === 1, () => 'recreate')
    await new Promise<void>(resolve => first.flow.restore(snapshot => {
      replay = snapshot.length
      void send('write', 0, encoder.encode(snapshot).buffer)
      resolve()
    }))
    await until(() => !replay, () => 'replay')
    const ms = performance.now() - t
    assert.deepEqual((await inspect())[0], original)
    console.log(JSON.stringify({ work: 'hidden', lines, retained: round(retained), early: round(early), perTab: round(perTab), peakHost: round(peak), replay: round(ms) }))
  } finally {
    clearInterval(interval)
    listener.dispose()
    for (const s of streams) { s.flow.dispose(); s.kill() }
  }
}
