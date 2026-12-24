import { basename, relative } from 'node:path'
import type { ToolDiff } from './model'
import { diffLimit, WorkingTree, type FileChange } from './workingTree'

/** A tool call that can write files. An edit tool names its `paths` and reports its own changes, and a shell has a `command`. */
export interface Work { owner: object; start: number; end?: number; command?: string; paths?: string[]; files: ToolDiff[] }

/** The report of a call can arrive a little after the call began to write. */
const delay = 200
/** The clock can be a little behind the time of a file. Windows moves it in steps of up to 16 ms. */
const tick = 20
const same = (a: string, b: string) => !relative(a, b)

/**
 * The working tree of a folder, for all sessions that work in it. Git only tells that a file changed, so the time of
 * the change tells which command did it. A change that can belong to several sessions goes to none of them.
 * shortcut: sees only the tool calls of this window, and not what a command writes after it went to the background
 */
export class SharedTree {
  // shortcut: folders inside each other do not know each other, use the top of the repository as the key if that disturbs
  private static readonly trees = new Map<string, SharedTree>()

  static of(cwd: string) {
    let shared = this.trees.get(cwd)
    if (!shared) this.trees.set(cwd, shared = new SharedTree(cwd))
    // The folder can be a repository by now.
    if (shared.tree.off) shared.tree = new WorkingTree(cwd)
    return shared
  }

  private tree: WorkingTree
  /** The sessions that have a turn. */
  private readonly turns = new Set<object>()
  private readonly works = new Set<Work>()
  private queue: Promise<void> = Promise.resolve()

  private constructor(cwd: string) { this.tree = new WorkingTree(cwd) }

  /** A turn begins. Earlier changes do not belong to it. */
  enter(owner: object) {
    this.turns.add(owner)
    void this.look()
  }

  /** A turn ends. What it left behind must not go to the next command of another session. */
  leave(owner: object) {
    const works = [...this.works].filter(work => work.owner === owner)
    if (!this.turns.delete(owner) && !works.length) return
    for (const work of works) work.end ??= Date.now()
    if (this.turns.size) void this.look()
    this.queue = this.queue.then(() => { for (const work of works) this.works.delete(work) })
  }

  /** `waits`: the call cannot write before `resume`, for example because the user must allow it. */
  begin(owner: object, waits = false) {
    const work: Work = { owner, start: 0, files: [] }
    if (waits) this.wait(work)
    else this.resume(work)
    this.works.add(work)
    return work
  }

  wait(work: Work) { work.start = Infinity }
  resume(work: Work) { work.start = Date.now() - delay }

  /** Gives what a command changed. For an edit tool this is nothing. */
  async finish(work: Work) {
    work.end = Date.now()
    await this.look(work, [...this.turns].every(owner => owner === work.owner))
    this.works.delete(work)
    return work.files.slice(0, diffLimit)
  }

  private look(finished?: Work, alone = false) {
    return this.queue = this.queue.then(async () => {
      for (const { time, ...file } of await this.tree.changes()) {
        const files = this.author(file.path, time, finished, alone)?.files
        const last = files?.filter(other => other.path === file.path).at(-1)
        // Another session can have changed the file in between, and that change is not part of this one.
        if (last?.newText === file.oldText) last.newText = file.newText
        else files?.push(file)
      }
    })
  }

  private author(path: string, time: FileChange['time'], finished: Work | undefined, alone: boolean) {
    // Nothing tells when a file was deleted.
    const works = [...this.works].filter(({ start, end = Infinity }) => start !== Infinity && (time === undefined || (start <= time && time <= end + tick)))
    if ([...works, ...finished ? [finished] : []].some(work => work.paths?.some(other => same(other, path)))) return
    const shells = works.filter(work => work.command !== undefined)
    const named = shells.filter(work => work.command!.includes(basename(path)))
    const found = named.length ? named : shells
    // Without another session, the change can also come from an earlier command that still runs in the background.
    if (!found.length) return alone && finished?.command !== undefined ? finished : undefined
    if (found.some(work => work.owner !== found[0].owner)) return
    return found.find(work => work === finished) ?? found[0]
  }
}
