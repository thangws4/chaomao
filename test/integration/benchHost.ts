import { product } from './benchPair'
import { loadavg } from 'node:os'
import { hidden } from './benchHidden'
import * as vscode from 'vscode'
import { strict as assert } from 'node:assert'
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { OutputFlow } from '../../src/terminalPanel/flow'
import { PtyHost, terminalEnv } from '../../src/terminalPanel/ptyHost'

declare const BENCH: { lines: number, workloads: string }
const home = process.env.HOME!
const mib = 1 << 20
const round = (n: number) => Math.round(n * 10) / 10
const host = new PtyHost(vscode.env.appRoot, false, () => assert.fail('PTY'))
const rss = () => process.memoryUsage.rss() / mib
function collect() {
  execFileSync(process.env.NODE_EXECUTABLE!, [join(home, 'collect.mjs')], { timeout: 10000 })
}
async function until(check: () => boolean, stage: () => string) {
  for (let n = 0; n < 12000; n++) {
    if (check()) return
    await wait(10)
  }
  throw Error('Timeout ' + stage())
}

export function activate() { return { run } }

async function run() {
  assert.ok(execFileSync('xwininfo', ['-root', '-tree'], { encoding: 'utf8' }).includes('Code'))
  console.log('Bench ' + vscode.version)
  const dir = vscode.Uri.file(join(home, 'bench'))
  const panel = vscode.window.createWebviewPanel('bench', 'Bench', vscode.ViewColumn.Beside,
    { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [dir] })
  const web = panel.webview
  const resource = (name: string) => web.asWebviewUri(vscode.Uri.joinPath(dir, name))
  let loaded = false
  web.onDidReceiveMessage(m => { if (m.loaded) loaded = true })
  web.html = `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${web.cspSource} 'unsafe-inline'; script-src 'nonce-localtest'">
<link rel="stylesheet" href="${resource('view.css')}"><div id="terminal" style="width:1050px;height:950px;transform-origin:0 0;transform:scale(.55)"></div><script nonce="localtest" src="${resource('view.js')}"></script>`
  await until(() => loaded, () => 'webview')
  const pids = execFileSync('ps', ['-eo', 'pid=,args='], { encoding: 'utf8' }).split('\n')
    .filter(s => s.includes(home + '/data') && s.includes('--type=renderer')).map(s => Number(s.trim().split(' ')[0]))
  assert.ok(pids.length >= 2)
  const renderer = () => pids.reduce((sum, pid) =>
    sum + Number(readFileSync('/proc/' + pid + '/status', 'utf8').match(/VmRSS:\s+(\d+)/)?.[1]) / 1024, 0)
  await wait(8000) // let startup tasks settle before measuring idle echo
  const line = 'a'.repeat(80) + '\n'
  writeFileSync(join(home, 'data.txt'), line.repeat(Math.ceil(20 * mib / line.length)).slice(0, 20 * mib))
  const colored = Buffer.from('\x1b[38;2;10;200;30m界🌍đà\x1b[0m '.repeat(4) + '\n')
  const unicode = Buffer.alloc(10 * mib, 32)
  for (let i = 0; i <= unicode.length - colored.length; i += colored.length) colored.copy(unicode, i)
  writeFileSync(join(home, 'unicode'), unicode)
  const post = (type: string, data?: string) => web.postMessage({ type, data })

  async function measure(work: string, lines: number) {
    const idle = work === 'idle'
    const reference = work === 'T0'
    const yes = reference || work === 'yes'
    const color = work.startsWith('unicode')
    const script = idle ? 'read -r go' :
      'read -r go; ' + (yes ? 'yes | head -c 50M' : color ? 'cat unicode' : 'cat data.txt')
    // Wait at a read barrier, just as the interactive shell waits at its prompt.
    // Closing the slave immediately can lose buffered bytes on EIO in node-pty.
    const size = (yes ? 75 * mib : color ? 10 * mib + Math.floor(10 * mib / colored.length) :
      idle ? 0 : 20 * mib + Math.floor(20 * mib / line.length)) + 2
    const pty = host.spawn({ file: '/bin/bash', args: ['--noprofile', '--norc', '-c', script + '; status=$?; read -r end; exit "$status"'] },
      { cols: 98, rows: 49, cwd: home, env: terminalEnv({}) })!
    let units = 0, ack = 0, bytes = 0, peak = 0, echoes = 0, inputs = 0
    let ready = false, enough = false, exit = -1
    let result: number[] | undefined
    const flow = new OutputFlow(work === 'unicode-control' ? { pause() {}, resume() {} } : pty, (data, skip) => {
      if (color) assert.ok(!skip)
      units += data.length
      bytes += Buffer.byteLength(data)
      if (data.includes('Z')) echoes += data.split('Z').length - 1
      assert.ok(!data.includes('\ufffd'))
      void web.postMessage({ type: 'output', data: new TextEncoder().encode(data).buffer })
      if (bytes - echoes === size && inputs === echoes && exit < 0) pty.write('\x04\x04')
    }, 98, 49, lines)
    // T0 used a 64 KiB batch and 1 MiB / 512 KiB watermarks, no host replay.
    let pending = '', paused = false
    let flushTimer: NodeJS.Timeout | undefined
    const flush = () => {
      clearTimeout(flushTimer)
      flushTimer = undefined
      const data = pending
      pending = ''
      if (!data) return
      units += data.length
      bytes += data.length
      echoes += data.split('Z').length - 1
      void web.postMessage({ type: 'output', data: new TextEncoder().encode(data).buffer })
      if (bytes - echoes === size && inputs === echoes) pty.write('\x04\x04')
    }
    const listener = web.onDidReceiveMessage(m => {
      if (m.ready) ready = true
      if (m.units) {
        ack += m.units
        if (paused && units - ack + pending.length < mib / 2) { paused = false; pty.resume() }
        if (!reference) flow.ack(m.units)
      }
      if (m.data && exit < 0 && bytes - echoes < size) { inputs++; flow.input(); pty.write(m.data) }
      if (m.enough) enough = true
      if (m.samples) result = m.samples
    })
    pty.onData(data => {
      if (reference) {
        pending += data
        const queued = units - ack + pending.length
        peak = Math.max(peak, queued)
        if (pending.length >= 65536) flush()
        else flushTimer ??= setTimeout(flush, 16)
        if (queued > mib && !paused) { paused = true; pty.pause() }
        return
      }
      if (color) {
        const cut = Math.floor(Math.random() * data.length)
        flow.push(data.slice(0, cut))
        flow.push(data.slice(cut))
      } else flow.push(data)
      peak = Math.max(peak, flow.backlog)
    })
    pty.onExit(e => { exit = e.exitCode; flow.flush() })
    await web.postMessage({ type: 'init', lines })
    await until(() => ready, () => work + ' init')
    await wait(400)
    collect()
    const base = [rss(), renderer()]
    const top = [...base]
    const sample = () => {
      top[0] = Math.max(top[0], rss())
      top[1] = Math.max(top[1], renderer())
    }
    const interval = setInterval(sample, 250)
    try {
      const t = performance.now()
      if (!color) void post('go')
      if (idle) await until(() => enough, () => 'idle echo')
      pty.write('\r')
      await until(() => exit >= 0 && ack === units && !flow.backlog, () =>
        JSON.stringify({ work, exit, bytes, echoes, size, units, ack, backlog: flow.backlog }))
      const sec = (performance.now() - t) / 1000
      sample()
      clearInterval(interval)
      await post('stop')
      await until(() => !!result, () => work + ' samples')
      assert.equal(exit, 0)
      assert.equal(ack, units)
      assert.equal(inputs, echoes)
      assert.equal(bytes, size + echoes)
      if (idle) assert.ok(result!.length >= 200)
      const values = result!.sort((a,b) => a-b)
      const metrics = { work, lines, load: loadavg().map(round), sec: round(sec), speed: idle ? undefined : round((yes ? 50 : color ? 10 : 20) / sec),
        n: values.length, p95: round(values[Math.ceil(values.length * .95)-1]), max: round(values.at(-1)!),
        bytes, ack, peak }
      if (reference) {
        console.log(JSON.stringify(metrics))
        return sec
      }
      if (yes) {
        await wait(15000)
        const delta = (a: number[]) => a.map((v,i) => round(v - base[i]))
        const after = delta([rss(), renderer()])
        collect()
        console.log(JSON.stringify({ ...metrics, base: base.map(round), top: delta(top), after,
          retained: delta([rss(), renderer()]) }))
      } else console.log(JSON.stringify(metrics))
      if (color) {
        await wait(500)
        return execFileSync(process.env.NODE_EXECUTABLE!, [join(home, 'capture.mjs')], { encoding: 'utf8' })
      }
    } finally {
      clearInterval(interval)
      clearTimeout(flushTimer)
      listener.dispose()
      flow.dispose()
      if (exit < 0) pty.kill()
    }
  }
  try {
    const { lines, workloads } = BENCH
    if (workloads === 'pair') {
      const seconds = await measure('T0', lines)
      assert.ok(typeof seconds === 'number')
      return await product(panel, host, lines, seconds, rss, renderer, until, collect)
    }
    if (workloads === 'hidden') return await hidden(panel, host, lines, rss, renderer, until, collect)
    for (const work of workloads.split(',')) {
      const image = await measure(work, lines)
      if (work === 'unicode') assert.equal(image, await measure('unicode-control', lines))
    }
  } finally { panel.dispose() }
}
