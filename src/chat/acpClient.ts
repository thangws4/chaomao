import { Readable, Writable } from 'node:stream'
import { client, ndJsonStream, RequestError, AGENT_METHODS, CLIENT_METHODS,
  type AnyMessage, type ClientContext, type RequestPermissionRequest, type RequestPermissionResponse,
  type SessionNotification } from '@agentclientprotocol/sdk/unstable'
import { launch } from './process'
import type { LaunchSpec } from './agents'
import type { ChatHost } from './host'

interface Callbacks {
  update(notification: SessionNotification): void
  permission(request: RequestPermissionRequest, signal: AbortSignal): Promise<RequestPermissionResponse>
  authorize(sessionId: string): AbortSignal
  trace(line: string): void
}

const methods = new Set<string>([...Object.values(AGENT_METHODS), ...Object.values(CLIENT_METHODS)])

export async function connect(spec: LaunchSpec, host: ChatHost, callbacks: Callbacks, signal: AbortSignal,
  operation: (ctx: ClientContext) => Promise<void>) {
  const { child, stop } = launch(spec.file, spec.args, spec.env, host.cwd)
  child.stderr.resume()
  child.stdin.on('error', () => {})
  const ended = new Promise<void>(resolve => {
    child.once('error', () => resolve())
    child.once('exit', () => resolve())
    child.stdout.once('end', resolve)
    signal.addEventListener('abort', () => resolve(), { once: true })
  })
  const handle = async <T>(sessionId: string, request: AbortSignal, run: (abort: AbortSignal) => T | Promise<T>) => {
    try {
      const abort = AbortSignal.any([signal, request, callbacks.authorize(sessionId)])
      abort.throwIfAborted()
      return await run(abort)
    } catch { throw RequestError.invalidParams({ reason: 'Denied' }) }
  }
  const app = client()
    .onNotification('session/update', ({ params }) => callbacks.update(params))
    .onNotification('*', ({ method, params }) => {
      if (!signal.aborted) spec.observe?.({ type: 'notification', method, params })
    })
    .onRequest('session/request_permission', ({ params, signal }) => callbacks.permission(params, signal))
    .onRequest('fs/read_text_file', ({ params: p, signal }) => handle(p.sessionId, signal, () => host.read(p)))
    .onRequest('fs/write_text_file', ({ params: p, signal }) => handle(p.sessionId, signal, s => host.write(p, s)))
    .onRequest('terminal/create', ({ params: p, signal }) => handle(p.sessionId, signal, s => host.create(p, s)))
    .onRequest('terminal/output', ({ params: p, signal }) => handle(p.sessionId, signal, () => host.job(p.terminalId).read()))
    .onRequest('terminal/wait_for_exit', ({ params: p, signal }) => handle(p.sessionId, signal, () => host.job(p.terminalId).done))
    .onRequest('terminal/kill', ({ params: p, signal }) => handle(p.sessionId, signal, () => host.stop(p.terminalId)))
    .onRequest('terminal/release', ({ params: p, signal }) => handle(p.sessionId, signal, () => host.stop(p.terminalId, true)))
  try {
    const stream = ndJsonStream(Writable.toWeb(child.stdin) as WritableStream<Uint8Array>,
      Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>)
    const trace = (direction: string, m: AnyMessage) => {
      const name = 'method' in m ? methods.has(m.method) ? m.method : 'extension' : 'error' in m ? 'error' : 'response'
      callbacks.trace(direction + ' ' + name)
    }
    const writer = stream.writable.getWriter()
    await app.connectWith({
      readable: stream.readable.pipeThrough(new TransformStream({
        transform(message, controller) { trace('←', message); controller.enqueue(message) }
      })),
      writable: new WritableStream({ write(message) { trace('→', message); return writer.write(message) } })
    }, async ctx => {
      await Promise.race([operation(ctx), ended])
    })
  } finally {
    await stop()
  }
}
