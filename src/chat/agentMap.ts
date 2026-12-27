import { readdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import { realFolder } from '../core/safePath'
import type { Account, ProviderId } from '../core/types'
import { agentCommand, agentHomes, codexRuns, expand, redirect } from './agentCommand'
import { ClaudeLog, CodexLog, tail, type Step } from './agentLogs'
import type { Work } from './agents'
import type { Job, Segment } from './conversation'
import type { ChatItem } from './model'
import { display } from './patch'
import { displayText, excerpt } from './preview'
import type { AgentDetail, AgentNode } from './protocol'

const line = (value: string, limit = 160) => displayText(value).replace(/\s+/g, ' ').trim().slice(0, limit)
const whole = ({ full, command }: Work) => full ?? command ?? ''
type Entry = { node: AgentNode; steps: Step[]; command?: string; prompt?: string; output?: () => Promise<string | undefined>
  /** The Codex session of this node. */
  run?: string
  subagent?: boolean }

/** Names every agent that a session started, with its model, effort, account and progress. */
export class AgentMap {
  private readonly codex = new Map<string, CodexLog>()
  private readonly claude = new Map<string, ClaudeLog>()
  private entries = new Map<string, Entry>()
  private busy?: Promise<AgentNode[]>

  constructor(private readonly part: Segment, private readonly accounts: () => Account[]) {}

  nodes(jobs: Job[]) {
    return this.busy ??= this.build(jobs).finally(() => { this.busy = undefined })
  }

  async detail(id: string): Promise<AgentDetail | undefined> {
    const entry = this.entries.get(id)
    if (!entry) return
    const output = entry.steps.length ? undefined : await entry.output?.()
    return {
      command: entry.command && excerpt(entry.command).slice(0, 4000),
      prompt: entry.prompt && excerpt(entry.prompt).slice(0, 4000),
      output: output && excerpt(output),
      steps: entry.steps.slice(-40).map(step => ({ ...step, text: excerpt(step.text) }))
    }
  }

  /** How to name an agent in a request to the main agent. */
  target(id: string) {
    const entry = this.entries.get(id)
    if (!entry || entry.node.state !== 'running' || entry.node.inTurn || entry.node.job) return
    // A run that shares its command with others is named together with that command.
    let task = entry
    while (task.run === task.node.id && task.node.parent) task = this.entries.get(task.node.parent)!
    return { name: task.node.name, id: task.node.id, subagent: entry.subagent, run: entry.run, shared: task !== entry }
  }

  private label(provider: ProviderId, home?: string) {
    const account = this.accounts().find(a => a.provider === provider && (a.homeDir ?? join(homedir(), '.' + provider)) === home)
    return account && display(account.label)
  }

  /** The account folders that a command can use. An agent of the same provider inherits that of the session. */
  private homes(command: string, provider: ProviderId) {
    const { account } = this.part
    const normal = (provider === account.provider && account.homeDir) || join(homedir(), '.' + provider)
    return provider === 'antigravity' ? [normal] : agentHomes(command, provider, normal)
  }

  /** Says nothing if the command uses several accounts or one that is not known here. */
  private user(command: string, provider: ProviderId) {
    const homes = this.homes(command, provider)
    return homes.length === 1 ? this.label(provider, homes[0]) : undefined
  }

  private async build(jobs: Job[]) {
    const { session, account } = this.part
    const entries = new Map<string, Entry>()
    const add = (entry: Entry) => {
      const last = entry.steps.at(-1)
      if (last && entry.node.state === 'running') entry.node.activity = line(last.text)
      entries.set(entry.node.id, entry)
    }
    const work = session.tasks()
    // A command claims the runs that began after it. The latest command goes first.
    const claimed = new Set<string>()
    const runs = new Map<string, { log: CodexLog; home: string }[]>()
    const started = [...work].reverse().filter(task => agentCommand(whole(task))?.provider === 'codex')
    // Several commands can wait before they start Codex, so each first takes only as many runs as it names.
    for (const all of [false, true]) for (const task of started) {
      const found = await this.runs(task, claimed, all ? Infinity : codexRuns(whole(task)))
      runs.set(task.id, [...runs.get(task.id) ?? [], ...found].sort((a, b) => (a.log.startedAt ?? 0) - (b.log.startedAt ?? 0)))
    }
    for (const task of work) {
      const { id, name, startedAt, endedAt, state, tokens, inTurn, parent } = task
      const node: AgentNode = { id, parent, kind: 'command', name: display(name), state, startedAt, endedAt, tokens, inTurn }
      if (task.kind === 'agent') {
        const log = await this.subagent(id)
        const model = log?.model ?? task.model
        add({ node: { ...node, kind: 'agent', provider: 'claude', type: task.type && display(task.type), model: model && display(model),
          effort: log?.effort && display(log.effort), account: display(account.label) },
        steps: log?.steps ?? [], prompt: task.prompt ?? log?.prompt, subagent: true })
        continue
      }
      const cli = agentCommand(whole(task))
      const output = async () => {
        const own = task.output && basename(task.output) === id + '.output' ? await tail(task.output) : undefined
        const file = own ? undefined : redirect(expand(whole(task)))
        return own || (file ? await tail(file, startedAt - 1000) : undefined)
      }
      const found = runs.get(id) ?? []
      const main = found.length === 1 ? found[0] : undefined
      add({ command: task.command, output, prompt: main?.log.prompt, steps: main?.log.steps ?? [], run: main?.log.id,
        node: { ...node, ...(cli && { kind: found.length > 1 ? 'command' as const : 'agent' as const, provider: cli.provider,
          model: main?.log.model ?? cli.model, effort: main?.log.effort ?? cli.effort, tokens: main?.log.tokens,
          account: main ? this.label('codex', main.home) : this.user(whole(task), cli.provider) }) } })
      if (!main) {
        for (const { log, home } of found) add({ steps: log.steps, prompt: log.prompt, run: log.id, node: {
          id: log.id!, parent: found.some(r => r.log.id === log.parent) ? log.parent : id, kind: 'agent', provider: 'codex',
          name: line(log.prompt ?? 'Codex', 80), model: log.model, effort: log.effort, account: this.label('codex', home), tokens: log.tokens,
          // The command decides when its runs are over. An interrupted run writes no end.
          state: log.state === 'running' && state !== 'running' ? state : log.state, startedAt: log.startedAt ?? startedAt, endedAt: log.endedAt ?? endedAt
        } })
      }
    }
    // Other providers report subagents only as cards. Claude's cards repeat its tasks.
    const known = work.some(task => task.kind === 'agent')
    for (const item of session.model.items) {
      if (item.kind !== 'subagent' || known) continue
      const { name, task, state } = item
      add({ steps: [], prompt: task, subagent: true, node: { id: 'item-' + item.id, kind: 'agent', provider: account.provider, name: display(name), account: display(account.label),
        state: state === 'pending' || state === 'running' || state === 'requires_action' ? 'running' : state === 'failed' ? 'failed' :
          state === 'completed' || state === 'idle' ? 'completed' : 'stopped' } })
    }
    for (const job of jobs) add(this.job(job))
    this.entries = entries
    return [...entries.values()].map(e => e.node)
  }

  private job({ id, title, account, session, live, outcome, startedAt, endedAt }: Job): Entry {
    const { model, models, effort, context } = session.header
    const user = session.model.items.find((i): i is Extract<ChatItem, { kind: 'user' }> => i?.kind === 'user')
    const steps = session.model.items.flatMap((i): Step[] => i.kind === 'tool'
      ? [{ kind: i.toolKind === 'execute' ? 'command' : 'tool', text: i.title, ...(i.status === 'failed' && { failed: true }) }]
      : i.kind === 'assistant' && i.markdown.trim() ? [{ kind: 'message', text: i.markdown.slice(0, 600) }] : [])
    return { steps, prompt: user?.text, node: {
      id, kind: 'agent', job: true, provider: account.provider, name: title, account: display(account.label), startedAt, endedAt,
      model: models?.find(m => m.id === model)?.name ?? model, effort: effort?.choices.find(c => c.id === effort.current)?.name,
      tokens: context?.used, waiting: session.status === 'permission',
      state: live ? 'running' : outcome === 'completed' ? 'completed' : outcome === 'failed' || outcome === 'quota' ? 'failed' : 'stopped'
    } }
  }

  private async subagent(id: string) {
    const { session: { sessionId, cwd }, account } = this.part
    if (!sessionId || !/^[\w-]+$/.test(sessionId) || !/^[\w-]+$/.test(id)) return
    let log = this.claude.get(id)
    if (!log) this.claude.set(id, log = new ClaudeLog(join(account.homeDir ?? join(homedir(), '.claude'), 'projects',
      (await realFolder(cwd)).replace(/[^a-zA-Z0-9]/g, '-'), sessionId, 'subagents', 'agent-' + id + '.jsonl')))
    await log.update()
    return log
  }

  // Codex names each log by its local start time: sessions/2026/12/22/rollout-2026-12-22T10-51-21-<id>.jsonl
  private async runs(task: Work, claimed: Set<string>, limit: number) {
    const from = task.startedAt - 2000, to = (task.endedAt ?? Date.now()) + 2000
    const matches: { log: CodexLog; home: string; path: string }[] = []
    const { cwd } = this.part.session, folder = await realFolder(cwd)
    const command = expand(whole(task))
    // On Windows, a command can name a folder with other separators than the log.
    const slashes = (path: string) => path.replaceAll('\\', '/')
    for (const home of this.homes(command, 'codex')) {
      const day = new Date(from)
      day.setHours(12, 0, 0, 0)
      for (let i = 0; i < 3 && new Date(day).setHours(0, 0, 0, 0) <= to; i++, day.setDate(day.getDate() + 1)) {
        const dir = join(home, 'sessions', String(day.getFullYear()), String(day.getMonth() + 1).padStart(2, '0'), String(day.getDate()).padStart(2, '0'))
        for (const name of await readdir(dir).catch(() => [])) {
          const [, y, mo, d, h, mi, s] = /^rollout-(\d{4})-(\d\d)-(\d\d)T(\d\d)-(\d\d)-(\d\d)-[\w-]+\.jsonl$/.exec(name) ?? []
          const path = join(dir, name)
          const at = new Date(+y, +mo - 1, +d, +h, +mi, +s).getTime()
          if (!(at >= from && at <= to) || claimed.has(path) || matches.length >= 24) continue
          let log = this.codex.get(path)
          if (!log) this.codex.set(path, log = new CodexLog(path))
          await log.update()
          // Only non-interactive runs in this folder can belong to the command.
          if (!log.id || log.originator !== 'codex_exec' || (log.cwd !== cwd && log.cwd !== folder && !(log.cwd && slashes(command).includes(slashes(log.cwd))))) continue
          matches.push({ log, home, path })
        }
      }
    }
    // The latest runs belong to this command, each with the runs that it started itself.
    const root = ({ log }: { log: CodexLog }, depth = 8): string => {
      const parent = depth && matches.find(r => r.log.id === log.parent && r.log !== log)
      return parent ? root(parent, depth - 1) : log.id!
    }
    const roots = matches.filter(r => root(r) === r.log.id).sort((a, b) => (a.log.startedAt ?? 0) - (b.log.startedAt ?? 0)).map(r => r.log.id!)
    const own = new Set(roots.slice(Math.max(0, roots.length - limit)))
    const found = matches.filter(r => own.has(root(r)))
    for (const { path } of found) claimed.add(path)
    // `codex review` writes one log for the request and one for the reviewer that does the work.
    return found.filter(({ log }) => log.model || found.filter(r => r.log.parent === log.id).length !== 1)
  }
}
