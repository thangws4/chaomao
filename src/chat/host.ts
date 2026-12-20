import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { stat } from 'node:fs/promises'
import type { CreateTerminalRequest, ReadTextFileRequest, TerminalExitStatus, WriteTextFileRequest } from '@agentclientprotocol/sdk/unstable'
import { launch } from './process'
import { safePath } from '../core/safePath'

export interface HostIO {
  read(path: string): Promise<string>
  write(path: string, content: string, signal: AbortSignal): Promise<void>
  confirm(action: 'write' | 'execute', detail: string): Promise<boolean>
}

export const outputLimit = 20 * 1024
function terminal(command: string, args: string[], cwd: string, env: Record<string, string>, limit: number) {
  const { child, stop } = launch(command, args, env, cwd)
  child.stdin.on('error', () => {}).end()
  let exitStatus: TerminalExitStatus | undefined
  let output = Buffer.alloc(0), truncated = false
  const append = (chunk: Buffer) => {
    output = Buffer.concat([output, chunk])
    if (output.length <= limit) return
    truncated = true
    let start = output.length - limit
    while ((output[start] & 0xc0) === 0x80) start++
    output = output.subarray(start)
  }
  child.stdout.on('data', append)
  child.stderr.on('data', append)
  const done = new Promise<TerminalExitStatus>(resolve => {
    child.once('error', () => { exitStatus = { exitCode: 1 } })
    child.once('close', (exitCode, signal) => resolve(exitStatus ??= { exitCode, signal }))
  })
  return {
    done, read: () => ({ output: output.toString(), truncated, exitStatus }),
    stop
  }
}

export class ChatHost {
  private readonly jobs = new Map<string, ReturnType<typeof terminal>>()
  private readonly lifetime = new AbortController()
  constructor(readonly cwd: string, readonly folders: string[], private readonly io: HostIO) {}

  private async path(value: string, kind: 'file' | 'write' | 'directory') {
    const path = await safePath(value, this.cwd, this.folders, kind)
    if (!path) throw Error('path')
    this.lifetime.signal.throwIfAborted()
    return path
  }

  async read({ path, line, limit }: ReadTextFileRequest) {
    const file = await this.path(path, 'file')
    if ((await stat(file)).size > 5 * 1024 * 1024) throw Error('size')
    const content = await this.io.read(file)
    const start = (line ?? 1) - 1
    if (!Number.isSafeInteger(start) || start < 0 || (limit != null && (!Number.isSafeInteger(limit) || limit < 0))) throw Error('range')
    return { content: content.split('\n').slice(start, limit == null ? undefined : start + limit).join('\n') }
  }

  async write({ path, content }: WriteTextFileRequest, signal: AbortSignal) {
    const file = await this.path(path, 'write')
    if (!await this.io.confirm('write', file) || await this.path(path, 'write') !== file) throw Error('denied')
    signal.throwIfAborted()
    await this.io.write(file, content, signal)
    return {}
  }

  async create(request: CreateTerminalRequest, signal: AbortSignal) {
    const { args = [], command, env = [], outputByteLimit } = request
    const cwd = await this.path(request.cwd ?? this.cwd, 'directory')
    const limit = Math.min(outputByteLimit ?? outputLimit, outputLimit)
    if (!Number.isSafeInteger(limit) || limit < 0 || !command || /[\p{Cc}]/u.test(command)) throw Error('command')
    // Bare commands use PATH. Explicit paths and file operands stay inside the roots.
    const file = /[\\/]/.test(command) ? await this.path(resolve(cwd, command), 'file') : command
    const checkOperands = async () => {
      for (const arg of args) {
        const value = arg.replace(/^--?[\w-]+=/, '')
        if (!value) continue
        if (value.split(/[\\/]/).includes('..')) throw Error('path')
        const path = resolve(cwd, value)
        if (!await safePath(path, this.cwd, this.folders, 'write') &&
            !await safePath(path, this.cwd, this.folders, 'directory')) throw Error('path')
      }
    }
    await checkOperands()
    if (env.some(e => !/^(?:LANG|LC_ALL|TERM|NO_COLOR|CI)$/.test(e.name))) throw Error('env')
    const detail = JSON.stringify({ cwd, command: file, args, env: env.map(e => e.name) }, null, 2)
    if (!await this.io.confirm('execute', detail) || await this.path(request.cwd ?? this.cwd, 'directory') !== cwd) throw Error('denied')
    await checkOperands()
    this.lifetime.signal.throwIfAborted()
    signal.throwIfAborted()
    if (this.jobs.size >= 16) throw Error('limit')
    const terminalId = randomUUID()
    this.jobs.set(terminalId, terminal(file, args, cwd, Object.fromEntries(env.map(e => [e.name, e.value])), limit))
    return { terminalId }
  }

  job(id: string) {
    const job = this.jobs.get(id)
    if (!job) throw Error('terminal')
    return job
  }

  async stop(id: string, release = false) {
    await this.job(id).stop()
    if (release) this.jobs.delete(id)
    return {}
  }

  async dispose() {
    this.lifetime.abort()
    await Promise.all([...this.jobs.keys()].map(id => this.stop(id, true)))
  }
}
