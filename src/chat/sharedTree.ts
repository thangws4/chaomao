import { randomUUID } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { basename, join, relative } from 'node:path'
import { diffLines } from 'diff'
import { inside } from '../core/safePath'
import type { ToolDiff } from './model'
import { diffLimit, WorkingTree, type FileChange } from './workingTree'

/** A change that commands of several sessions can have made. */
export interface Unclear extends ToolDiff { id: string; added: number; removed: number; commands: string[] }
/** A session. `unsure` gets the changes that can be from it or from another one. */
export interface Owner { unsure?(change: Unclear): void }

/** A tool call that can write files. An edit tool names its `paths` and reports its own changes, and any other one has a `command`. */
export interface Work {
  owner: Owner; tree: SharedTree; start: number; end?: number; command?: string; paths?: string[]; files: ToolDiff[]
  /** It rarely writes to the project, for example a server in the background, so other commands go first until it did. */
  weak?: boolean; wrote?: boolean
  /** The command runs in the background, and this gets its changes as they are found. */
  report?: (files: ToolDiff[]) => void
}

/** The report of a call can arrive a little after the call began to write. */
const delay = 200
/** The same if no other session works, so that nothing can be mixed up. */
const longDelay = 2000
/** The clock can be a little behind the time of a file. Windows moves it in steps of up to 16 ms. */
const tick = 20
const real = (path: string) => { try { return realpathSync(path) } catch { return path } }

/**
 * The working tree of a folder, for all sessions that work in it. Git only tells that a file changed, so the time of
 * the change tells which command did it.
 * shortcut: another window or a CLI in a terminal is not known. What it writes while a command runs here goes to that command
 */
export class SharedTree {
  private static readonly trees = new Map<string, SharedTree>()
  /** The sessions that have a turn, and when their last call ended. */
  private static readonly turns = new Map<Owner, { tree: SharedTree; since: number }>()
  private static readonly works = new Set<Work>()
  /** When the user saved a file in the editor. */
  private static readonly saves = new Map<string, number>()

  static of(cwd: string) {
    let shared = this.trees.get(cwd)
    if (!shared) this.trees.set(cwd, shared = new SharedTree(cwd))
    // The folder can be a repository by now.
    if (shared.tree.off) shared.tree = new WorkingTree(cwd)
    return shared
  }

  /** The user, and no command, wrote this file. */
  static saved(path: string) {
    const file = real(path)
    if ([...this.trees.values()].some(tree => inside(tree.folder, file))) this.saves.set(file, Date.now())
  }

  private tree: WorkingTree
  private readonly folder: string
  private queue: Promise<void> = Promise.resolve()

  private constructor(private readonly cwd: string) {
    this.tree = new WorkingTree(cwd)
    this.folder = real(cwd)
  }

  /** A turn begins. Earlier changes do not belong to it. */
  enter(owner: Owner) {
    SharedTree.turns.set(owner, { tree: this, since: Date.now() })
    void this.look()
  }

  /** A turn ends. What it left behind must not go to the next command of another session. Commands in the background go on, except with `all`. */
  leave(owner: Owner, all = false) {
    const works = [...SharedTree.works].filter(work => work.owner === owner && (all || !work.report))
    if (!SharedTree.turns.delete(owner) && !works.length) return
    for (const work of works) work.end ??= Date.now()
    void this.lookAround().then(() => { for (const work of works) SharedTree.works.delete(work) })
  }

  /** `waits`: the call cannot write before `resume`, for example because the user must allow it. `ended`: its start was not reported. */
  begin(owner: Owner, state?: 'waits' | 'ended') {
    const work: Work = { owner, tree: this, start: 0, files: [] }
    if (state === 'waits') this.wait(work)
    else this.resume(work)
    if (state === 'ended') work.start = SharedTree.turns.get(owner)?.since ?? work.start
    SharedTree.works.add(work)
    return work
  }

  wait(work: Work) { work.start = Infinity }
  resume(work: Work) { work.start = Date.now() - delay }

  /** The call has ended, but its command goes on until `finish`. */
  detach(work: Work, report: (files: ToolDiff[]) => void) {
    work.report = report
    work.weak = true
    return this.look()
  }

  /** Gives what a command changed. For an edit tool this is nothing. */
  async finish(work: Work) {
    work.end = Date.now()
    const turn = SharedTree.turns.get(work.owner)
    if (turn) turn.since = work.end
    await this.lookAround(work)
    SharedTree.works.delete(work)
    return work.files.splice(0).slice(0, diffLimit)
  }

  /** Whether one of the two folders is inside the other, so that both see the same files. */
  private near(other: SharedTree) { return inside(this.folder, other.folder) || inside(other.folder, this.folder) }

  /** Sessions in a folder inside this one, or around it, must also see a change before its command is forgotten. */
  private async lookAround(finished?: Work) {
    const busy = new Set([...[...SharedTree.turns.values()].map(turn => turn.tree), ...[...SharedTree.works].map(work => work.tree)])
    const alone = [...SharedTree.turns].every(([owner, { tree }]) => owner === finished?.owner || !this.near(tree))
    await Promise.all([...busy].filter(tree => this.near(tree)).map(tree => tree.look(finished, alone)))
  }

  private look(finished?: Work, alone = false) {
    return this.queue = this.queue.then(async () => {
      for (const { time, ...file } of await this.tree.changes()) {
        const work = this.author(file, time, finished, alone)
        // The other folder reports its own changes.
        if (work?.tree !== this) continue
        work.wrote = true
        const last = work.files.filter(other => other.path === file.path).at(-1)
        // Another session can have changed the file in between, and that change is not part of this one.
        if (last?.newText === file.oldText) last.newText = file.newText
        else work.files.push(file)
      }
      for (const { tree, files, report } of SharedTree.works) if (tree === this && files.length) report?.(files.splice(0))
    })
  }

  private place(path: string) { return join(this.folder, relative(this.cwd, path)) }

  private author(file: ToolDiff, time: FileChange['time'], finished: Work | undefined, alone: boolean) {
    const path = this.place(file.path), saved = SharedTree.saves.get(path)
    if (time !== undefined && saved !== undefined && time <= saved + tick && time >= saved - longDelay) return
    // Nothing tells when a file was deleted.
    const works = [...SharedTree.works].filter(({ tree, start, end = Infinity }) => this.near(tree) && start !== Infinity &&
      (time === undefined || (start <= time && time <= end + tick)))
    if ([...works, ...finished ? [finished] : []].some(work => work.paths?.some(other => !relative(work.tree.place(other), path)))) return
    const commands = works.filter(work => work.command !== undefined)
    const named = commands.filter(work => work.command!.includes(basename(path)))
    const likely = commands.filter(work => !work.weak || work.wrote)
    const found = named.length ? named : likely.length ? likely : commands
    if (!found.length) return alone && finished?.command !== undefined && time !== undefined && time >= finished.start - longDelay ? finished : undefined
    const owners = [...new Set(found.map(work => work.owner))]
    // Within a session, the call that just ended is the best guess.
    if (owners.length === 1) return (named.length ? named : commands).find(work => work === finished && work.owner === owners[0]) ?? found[0]
    const lines = diffLines(file.oldText, file.newText, { timeout: 25 }) ?? []
    const count = (key: 'added' | 'removed') => lines.reduce((n, part) => n + (part[key] ? part.count : 0), 0)
    const change = { ...file, id: randomUUID(), added: count('added'), removed: count('removed'), commands: found.map(work => work.command!) }
    for (const owner of owners) if (found.some(work => work.owner === owner && work.tree === this)) owner.unsure?.(change)
  }
}
