import { expect, it, vi } from 'vitest'
import type { WebviewView } from 'vscode'
import { Birds, runningAgents } from '../../src/chat/birds'
import type { Work } from '../../src/chat/agents'
import type { Segment } from '../../src/chat/conversation'
import type { ProviderId } from '../../src/core/types'

vi.mock('vscode', () => ({ l10n: { t: (s: string) => s } }))

function part(provider: ProviderId, running: boolean, tasks: Partial<Work>[] = [], items: object[] = [], closed = false) {
  const signal = closed ? AbortSignal.abort() : new AbortController().signal
  return { account: { provider }, session: { running, lifetime: { signal }, tasks: () => tasks, model: { items } } } as unknown as Segment
}
const agent = { kind: 'agent', state: 'running' } as const
const codex = { kind: 'command', state: 'running', command: 'codex exec "Review"' } as const
const card = (state: string) => ({ kind: 'subagent', state })

it('counts every running agent once, with its own provider', () => {
  expect(runningAgents([part('claude', false), part('codex', false)])).toEqual([])
  expect(runningAgents([part('codex', true), part('claude', true)])).toEqual(['claude', 'codex'])
  // Claude reports a subagent as a task and as a card.
  expect(runningAgents([part('claude', true, [agent, { ...agent, state: 'completed' }], [card('running')])])).toEqual(['claude', 'claude'])
  expect(runningAgents([part('antigravity', true, [], [card('running'), card('pending'), card('completed')])]))
    .toEqual(['antigravity', 'antigravity', 'antigravity'])
  // Background work goes on after the turn. An ordinary command is not an agent.
  expect(runningAgents([part('claude', false, [agent, codex, { ...codex, command: 'pnpm test' }])])).toEqual(['claude', 'codex'])
  expect(runningAgents([part('claude', true, [agent], [], true)])).toEqual([])
})

it('sends the birds when the page is ready and when the agents differ', () => {
  const birds = new Birds(), postMessage = vi.fn()
  let ready = () => {}
  birds.resolveWebviewView({ onDidDispose() {}, webview: { postMessage, onDidReceiveMessage: (f: () => void) => { ready = f } } } as unknown as WebviewView)
  ready()
  expect(postMessage).toHaveBeenLastCalledWith({ birds: [], text: 'No agents running' })
  const parts = [part('codex', true), part('claude', true, [agent])]
  birds.update(parts)
  birds.update(parts)
  expect(postMessage).toHaveBeenCalledTimes(2)
  expect(postMessage).toHaveBeenLastCalledWith({ birds: ['claude', 'claude', 'codex'], text: 'Claude × 2 · Codex × 1' })
})
