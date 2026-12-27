import type { ProviderId } from '../core/types'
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
      (task.kind === 'agent' ? provider : agentCommand(task.full ?? task.command ?? '')?.provider) ?? [])
    if (!session.running) return started
    // Other providers report subagents only as cards. Claude's cards repeat its tasks.
    const cards = tasks.some(task => task.kind === 'agent') ? [] : session.model.items.filter(item =>
      item.kind === 'subagent' && (item.state === 'pending' || item.state === 'running' || item.state === 'requires_action'))
    return [provider, ...started, ...cards.map(() => provider)]
  }).sort()
}
