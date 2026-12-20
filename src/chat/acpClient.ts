import { Readable, Writable } from 'node:stream'
import { client, ndJsonStream, AGENT_METHODS, CLIENT_METHODS,
  type AnyMessage, type ClientContext, type RequestPermissionRequest, type RequestPermissionResponse,
  type SessionNotification } from '@agentclientprotocol/sdk/unstable'
import { launch } from './process'
import type { LaunchSpec } from './agents'

interface Callbacks {
  update(notification: SessionNotification): void
  permission(request: RequestPermissionRequest, signal: AbortSignal): Promise<RequestPermissionResponse>
  notification(method: string, params: unknown): void
  trace(line: string): void
}

const methods = new Set<string>([...Object.values(AGENT_METHODS), ...Object.values(CLIENT_METHODS)])

export async function connect(spec: LaunchSpec, cwd: string, callbacks: Callbacks, signal: AbortSignal,
  operation: (ctx: ClientContext) => Promise<void>) {
  const { child, stop } = launch(spec.file, spec.args, spec.env, cwd)
  child.stderr.resume()
  child.stdin.on('error', () => {})
  const app = client()
    .onNotification('session/update', ({ params }) => callbacks.update(params))
    .onNotification('*', ({ method, params }) => {
      if (!signal.aborted) callbacks.notification(method, params)
    })
    .onRequest('session/request_permission', ({ params, signal }) => callbacks.permission(params, signal))
  try {
    const stream = ndJsonStream(Writable.toWeb(child.stdin) as WritableStream<Uint8Array>,
      Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>)
    const trace = (direction: string, m: AnyMessage) => {
      const name = 'method' in m ? methods.has(m.method) ? m.method : 'extension' : 'error' in m ? 'error' : 'response'
      callbacks.trace(direction + ' ' + name)
    }
    const writer = stream.writable.getWriter()
    const connection = app.connect({
      readable: stream.readable.pipeThrough(new TransformStream({
        transform(message, controller) { trace('←', message); controller.enqueue(message) }
      })),
      writable: new WritableStream({ write(message) { trace('→', message); return writer.write(message) } })
    })
    const close = () => connection.close()
    child.once('error', close)
    child.once('exit', close)
    signal.addEventListener('abort', close, { once: true })
    try {
      await operation(connection.agent)
      await connection.closed
    } finally {
      signal.removeEventListener('abort', close)
      close()
    }
  } finally {
    await stop()
  }
}
