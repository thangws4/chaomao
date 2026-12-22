import { randomBytes } from 'node:crypto'
import { l10n, type WebviewView, type WebviewViewProvider } from 'vscode'
import { providerNames, type ProviderId } from '../core/types'
import { agentCommand } from './agentCommand'
import type { Segment } from './conversation'

/** The provider of every agent that works now: main agents, tasks, subagents and CLIs that an agent started. */
export function runningAgents(parts: Segment[]) {
  return parts.flatMap(({ account: { provider }, session }): ProviderId[] => {
    // A closed session keeps the last state of its tasks.
    if (session.lifetime.signal.aborted) return []
    const tasks = session.tasks()
    // shortcut: a command that starts several CLIs counts once, read their logs as AgentMap does if that matters.
    const started = tasks.filter(task => task.state === 'running').flatMap(task =>
      (task.kind === 'agent' ? provider : agentCommand(task.command ?? '')?.provider) ?? [])
    if (!session.running) return started
    // Other providers report subagents only as cards. Claude's cards repeat its tasks.
    const cards = tasks.some(task => task.kind === 'agent') ? [] : session.model.items.filter(item =>
      item.kind === 'subagent' && (item.state === 'pending' || item.state === 'running' || item.state === 'requires_action'))
    return [provider, ...started, ...cards.map(() => provider)]
  }).sort()
}

/** Shows one flying bird for each running agent, in the Explorer. */
export class Birds implements WebviewViewProvider {
  private view?: WebviewView
  private agents: ProviderId[] = []

  /** Runs for each piece of a response, so it does the work only when the agents differ. */
  update(parts: Segment[]) {
    const agents = runningAgents(parts)
    if (agents.join() === this.agents.join()) return
    this.agents = agents
    this.post()
  }

  private post() {
    const text = [...new Set(this.agents)].map(id => `${providerNames[id]} × ${this.agents.filter(a => a === id).length}`)
    void this.view?.webview.postMessage({ birds: this.agents, text: text.join(' · ') || l10n.t('No agents running') })
  }

  resolveWebviewView(view: WebviewView) {
    this.view = view
    view.webview.options = { enableScripts: true, localResourceRoots: [] }
    // The page starts again each time the view is shown, and then asks for the birds.
    view.webview.onDidReceiveMessage(() => this.post())
    view.onDidDispose(() => { if (this.view === view) this.view = undefined })
    view.webview.html = page(randomBytes(24).toString('base64'))
  }
}

const page = (nonce: string) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'">
<style nonce="${nonce}">
body { margin: 0; padding: 0; overflow: hidden }
#text { position: absolute; top: 4px; left: 12px; right: 12px; font-size: .85em; color: var(--vscode-descriptionForeground) }
#sky { position: absolute; inset: 24px 8px 4px; container-type: size }
.bird { --x: calc((100cqw - 34px) * var(--at)); position: absolute; top: calc((100cqh - 30px) * var(--lane)); width: 34px; height: 30px;
  transform: translateX(var(--x)); animation: fly var(--time) linear var(--delay) infinite }
.bird svg { display: block; width: 100%; height: 100%; overflow: visible; animation: bob 1.7s ease-in-out var(--delay) infinite alternate }
.wing { transform-origin: 0 13px; animation: flap .32s ease-in-out var(--delay) infinite alternate }
.claude { color: var(--vscode-charts-orange) }
.codex { color: var(--vscode-charts-blue) }
.antigravity { color: var(--vscode-charts-purple) }
.idle { color: var(--vscode-descriptionForeground); top: auto; bottom: 0 }
.idle, .idle * { animation: none !important }
.idle .wing { transform: rotate(-12deg) scaleY(-.35) }
.idle .far { display: none }
@keyframes fly {
  0% { transform: translateX(0) scaleX(1) }
  47% { transform: translateX(calc(100cqw - 34px)) scaleX(1) }
  50% { transform: translateX(calc(100cqw - 34px)) scaleX(-1) }
  97% { transform: translateX(0) scaleX(-1) }
  100% { transform: translateX(0) scaleX(1) }
}
@keyframes bob { from { transform: translateY(-2px) } to { transform: translateY(2px) } }
@keyframes flap { from { transform: scaleY(1) } to { transform: scaleY(-.7) } }
body.vscode-reduce-motion * { animation: none !important }
@media (prefers-reduced-motion: reduce) { * { animation: none !important } }
</style></head><body>
<div id="text"></div><div id="sky" aria-hidden="true"></div>
<template id="bird"><svg viewBox="0 0 34 30" fill="currentColor">
<path class="wing far" opacity=".55" d="M20 14C20 8 17 3 12 1C12 6 12 10 14 15Z"/>
<path d="M1 14.5L10 14C13 11 17 10.5 20.5 10.5C20.5 8 20 5.5 18.5 3.5C22 4.5 24 6 25.3 8.2C27 8.8 28 10 28.3 11.3L33 13L28.2 14.2C27 18.5 22.5 20.5 18 20.5C14 20.5 11 19 9 17.2L2 18.5L4 16.3Z"/>
<circle cx="25" cy="11.4" r="1.1" fill="var(--vscode-sideBar-background)"/>
<circle cx="23.2" cy="14.4" r="1.5" fill="var(--vscode-charts-red)"/>
<path class="wing" stroke="var(--vscode-sideBar-background)" stroke-width=".8" d="M19 14.5C18 8 13 3 6 1.5C7 7 8.5 12 12.5 15.5Z"/>
</svg></template>
<script nonce="${nonce}">
const sky = document.getElementById('sky')
addEventListener('message', ({ data }) => {
  document.getElementById('text').textContent = data.text
  // The birds that stay keep their flight.
  const wanted = data.birds.length ? [...data.birds] : ['idle']
  for (const bird of [...sky.children]) {
    const i = wanted.indexOf(bird.dataset.agent)
    if (i < 0) bird.remove()
    else wanted.splice(i, 1)
  }
  for (const agent of wanted) {
    const used = [...sky.children].map(bird => bird.dataset.slot)
    let slot = 0
    while (used.includes(String(slot))) slot++
    const bird = document.createElement('div')
    bird.className = 'bird ' + agent
    Object.assign(bird.dataset, { agent, slot })
    // These steps spread any number of birds over the sky.
    const at = (slot * .618 + .15) % 1, time = 11 + slot * 1.7 % 6
    for (const [name, value] of [['--at', at], ['--lane', (slot * .755 + .3) % 1], ['--time', time + 's'], ['--delay', -at * time + 's']])
      bird.style.setProperty(name, value)
    bird.append(document.getElementById('bird').content.cloneNode(true))
    sky.append(bird)
  }
})
acquireVsCodeApi().postMessage('ready')
</script></body></html>`
