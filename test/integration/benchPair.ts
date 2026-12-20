import { loadavg } from 'node:os'
import { strict as assert } from 'node:assert'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import * as vscode from 'vscode'
import { CodexAdapter } from '../../src/providers/codex/adapter'
import { SessionManager } from '../../src/terminalPanel/sessionManager'
import type { Pty, PtyHost } from '../../src/terminalPanel/ptyHost'

const home = process.env.HOME!
const mib = 1 << 20
const round = (n: number) => Math.round(n * 10) / 10

export async function product(panel: vscode.WebviewPanel, host: PtyHost, lines: number, reference: number,
  rss: () => number, renderer: () => number, until: (check: () => boolean, stage: () => string) => Promise<void>, collect: () => void) {
  const web = panel.webview
  const account = { id: 'local', provider: 'codex' as const, label: 'Bench', isSystemDefault: true, createdAt: 0, order: 0 }
  const adapter = new CodexAdapter(() => assert.fail())
  adapter.launchArgs = () => ['/bin/true']
  let pty!: Pty
  const spawn = host.spawn.bind(host)
  let prompt = false, prepared = false, measuring = false
  let bytes = 0, ack = 0, peak = 0, inputs = 0, echoes = 0
  let status = false, skipped = 0, supersededEcho = 0
  const size = 75 * mib + 2
  const done = () => bytes - echoes === size && ack === bytes && inputs === echoes
  host.spawn = (profile, options) => {
    options.env.PS1 = '\x1b]0;Bench\x07$ '
    pty = spawn(profile, options)!
    pty.onData(data => {
      if (!measuring) {
        if (data.includes(']0;Bench')) prompt = true
        if (data.includes('STARTED')) prepared = true
        if (data.includes('OK-0')) status = true
        return
      }
      bytes += data.length
      echoes += data.split('Z').length - 1
      peak = Math.max(peak, bytes - ack)
    })
    return pty
  }
  const manager = new SessionManager(vscode.Uri.file(join(home, 'bench')), {
    account: () => account, header: () => ({ windows: [] }), focus() {}, refresh() {}, launch() {},
    collapsed: () => false, remember() {}
  }, host)
  let ready = false, samples: number[] | undefined
  const listener = web.onDidReceiveMessage(m => {
    if (m.type === 'ready') ready = true
    if (measuring && m.type === 'ack') ack += m.units
    if (measuring && m.type === 'input') inputs++
    if (m.samples) { samples = m.samples; skipped = m.skipped; supersededEcho = m.supersededEcho }
  })
  try {
    manager.restore(panel, { ids: [], active: 0 })
    await until(() => ready, () => 'ready')
    assert.ok(await manager.open(account, adapter, true, '1'))
    await until(() => prompt, () => 'prompt')
    pty.write("printf 'START%s' ED; read -r go; yes | head -c 50M; code=$?; read -r end; echo OK-$code\r")
    await until(() => prepared, () => 'read')
    await wait(500)
    collect()
    const base = [rss(), renderer()]
    const top = [...base]
    const sample = () => {
      top[0] = Math.max(top[0], rss())
      top[1] = Math.max(top[1], renderer())
    }
    const timer = setInterval(sample, 250)
    try {
      const load = loadavg().map(round)
      measuring = true
      const t = performance.now()
      void web.postMessage({ type: 'probe' })
      pty.write('\r')
      await until(done, () => JSON.stringify({ bytes, ack, inputs, echoes }))
      const sec = (performance.now() - t) / 1000
      await web.postMessage({ type: 'stopProbe' })
      await until(() => !!samples && done(), () => 'echo')
      measuring = false
      pty.write('\r')
      await until(() => status, () => 'status')
      sample()
      clearInterval(timer)
      const values = samples!.sort((a, b) => a-b)
      assert.equal(values.length, echoes)
      assert.ok(echoes > 100)
      assert.equal(supersededEcho, 0)
      assert.ok(peak <= 163840)
      const delta = (a: number[]) => a.map((v,i) => round(v - base[i]))
      await wait(15000)
      const after = delta([rss(), renderer()])
      collect()
      console.log(JSON.stringify({ work: 'product', lines, load, reference: round(reference), sec: round(sec),
        ratio: +(sec / reference).toFixed(3), n: echoes, p95: round(values[Math.ceil(.95 * echoes)-1]),
        max: round(values.at(-1)!), bytes, ack, peak, skipped, supersededEcho, top: delta(top), after, retained: delta([rss(), renderer()]) }))
    } finally { clearInterval(timer) }
  } finally {
    listener.dispose()
    host.spawn = spawn
    await manager.dispose()
  }
}
