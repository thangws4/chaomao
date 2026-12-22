import { mkdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import type { Env } from '../../core/env'
import { killTree, spawnCli, spawnError } from '../../core/exec'
import { CodexError, rpcError } from './usageParser'
import type { InitializeParams } from './protocol/InitializeParams'
import type { ClientNotification } from './protocol/ClientNotification'
import type { GetAccountParams } from './protocol/v2/GetAccountParams'
import type { GetAccountResponse } from './protocol/v2/GetAccountResponse'
import type { GetAccountRateLimitsParams } from './protocol/v2/GetAccountRateLimitsParams'
import type { GetAccountRateLimitsResponse } from './protocol/v2/GetAccountRateLimitsResponse'

interface Result {
  account: GetAccountResponse['account']
  limits?: GetAccountRateLimitsResponse
}

type Setting = { keyPath: string; value: boolean }

export function readCodex(env: Env, signal: AbortSignal, mode: 'identity' | 'usage') {
  return open(env, signal, mode)
}

/** Codex edits its own config.toml, so comments and other settings stay. */
export async function writeCodexConfig(env: Env, signal: AbortSignal, keyPath: string, value: boolean) {
  await open(env, signal, { keyPath, value })
}

async function open(env: Env, signal: AbortSignal, mode: 'identity' | 'usage' | Setting): Promise<Result> {
  signal.throwIfAborted()
  const session = new AbortController()
  const abort = () => session.abort(new Error('Aborted'))
  signal.addEventListener('abort', abort, { once: true })
  const timer = setTimeout(() => session.abort(new Error('Timeout')), 15_000)
  try {
    await Promise.race([
      mkdir(env.CODEX_HOME ?? join(homedir(), '.codex'), { recursive: true, mode: 0o700 }),
      new Promise<never>((_, reject) => session.signal.addEventListener('abort',
        () => reject(session.signal.reason), { once: true }))
    ])
    session.signal.throwIfAborted()
    return await exchange(env, session.signal, mode)
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', abort)
  }
}

function exchange(env: Env, signal: AbortSignal, mode: 'identity' | 'usage' | Setting) {
  const child = spawnCli('codex', ['app-server'], env)
  return new Promise<Result>((resolve, reject) => {
    let finished = false
    let expected = 1
    let account: Result['account'] = null
    const lines = createInterface({ input: child.stdout, crlfDelay: Infinity })
    const abort = () => finish(signal.reason)
    const disconnected = () => finish(new Error('Codex closed the connection'))
    const invalid = () => finish(new CodexError('unavailable', 'Invalid Codex response'))

    function finish(error?: Error, limits?: Result['limits']) {
      if (finished) return
      finished = true
      signal.removeEventListener('abort', abort)
      lines.close()
      const stopped = killTree(child)
      child.stdin.destroy()
      child.stdout.destroy()
      child.stderr.destroy()
      void Promise.resolve(stopped).then(() => {
        if (error) reject(error)
        else resolve({ account, limits })
      }, reject)
    }

    function send(message: object) {
      child.stdin.write(JSON.stringify(message) + '\n')
    }

    signal.addEventListener('abort', abort, { once: true })
    child.once('error', error => finish(spawnError(error)))
    child.once('exit', disconnected)
    child.stdin.on('error', disconnected)
    child.stderr.on('error', disconnected).resume()
    lines.on('error', disconnected)
    lines.on('close', disconnected)
    lines.on('line', line => {
      if (finished || !line.trim()) return
      try {
        const response = JSON.parse(line)
        if (response?.id !== expected || response.method) return
        if (response.error) return finish(rpcError(response.error))
        const result = response.result
        if (!result || typeof result !== 'object') return invalid()
        switch (expected++) {
          case 1:
            send({ method: 'initialized' } satisfies ClientNotification)
            if (typeof mode === 'object') {
              send({ method: 'config/value/write', id: 2, params: { ...mode, mergeStrategy: 'upsert' } })
              break
            }
            send({ method: 'account/read', id: 2, params: { refreshToken: false } satisfies GetAccountParams })
            break
          case 2:
            if (typeof mode === 'object') return finish()
            account = (result as GetAccountResponse).account
            if (account !== null && typeof account?.type !== 'string') return invalid()
            if (mode === 'identity' || !account || account.type !== 'chatgpt') return finish()
            send({ method: 'account/rateLimits/read', id: 3,
              params: { excludeResetCreditDetails: true } satisfies GetAccountRateLimitsParams })
            break
          case 3: finish(undefined, result)
        }
      } catch { invalid() }
    })
    const params: InitializeParams = {
      clientInfo: { name: 'agent_accounts', title: null, version: '0.1.0' }, capabilities: null
    }
    try { send({ method: 'initialize', id: 1, params }) } catch { disconnected() }
  })
}
