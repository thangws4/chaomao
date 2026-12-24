import { once } from 'node:events'
import { Readable, Writable } from 'node:stream'
import { setTimeout as sleep } from 'node:timers/promises'
import { McpOverAcpProvider, client, ndJsonStream, AGENT_METHODS, CLIENT_METHODS,
  type AnyMessage, type ClientContext, type CreateElicitationRequest, type CreateElicitationResponse,
  type RequestPermissionRequest, type RequestPermissionResponse,
  type SessionNotification } from '@agentclientprotocol/sdk/unstable'
import { launch } from './process'
import type { LaunchSpec } from './agents'

/** How a CLI ended that nobody stopped, with the last lines of its error output. */
export interface Exit { code: number | null; signal: string | null; error?: string; stderr: string }

interface Callbacks {
  update(notification: SessionNotification): void
  permission(request: RequestPermissionRequest, signal: AbortSignal): Promise<RequestPermissionResponse>
  question(request: CreateElicitationRequest, signal: AbortSignal): Promise<CreateElicitationResponse>
  notification(method: string, params: unknown): void
  /** The adapter of Claude asks before and after a file tool. */
  tool(params: unknown): Promise<{ context?: string }>
  trace(line: string): void
  exited(exit: Exit): void
}

const methods = new Set<string>([...Object.values(AGENT_METHODS), ...Object.values(CLIENT_METHODS)])

export async function connect(spec: LaunchSpec, cwd: string, callbacks: Callbacks, signal: AbortSignal,
  operation: (ctx: ClientContext, mcp: McpOverAcpProvider) => Promise<void>) {
  const { child, stop } = launch(spec.file, spec.args, spec.env, cwd)
  let stderr = '', error: string | undefined, lost = false
  child.stderr.setEncoding('utf8').on('data', (text: string) => { stderr = (stderr + text).slice(-2000) })
  child.once('error', (e: NodeJS.ErrnoException) => { error = e.code ?? e.message })
  child.stdin.on('error', () => {})
  const mcp = new McpOverAcpProvider()
  const app = client()
    .onRequest('mcp/message', mcp.handleRequest)
    .onNotification('session/update', ({ params }) => callbacks.update(params))
    .onNotification('*', ({ method, params }) => {
      if (!signal.aborted) callbacks.notification(method, params)
    })
    .onRequest('session/request_permission', ({ params, signal }) => callbacks.permission(params, signal))
    .onRequest('chaomao/tool', params => params, ({ params }) => callbacks.tool(params))
    .onRequest('elicitation/create', ({ params, signal }) => callbacks.question(params, signal))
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
    void connection.closed.then(() => { lost = true }, () => { lost = true })
    child.once('error', close)
    child.once('exit', close)
    signal.addEventListener('abort', close, { once: true })
    try {
      await operation(connection.agent, mcp)
      await connection.closed
    } finally {
      if (lost && !signal.aborted) {
        // The reason can arrive after the end of the connection. A job that the CLI left behind can keep its output open.
        if (!error) await Promise.race([once(child, 'close'), sleep(200)]).catch(() => {})
        if (!signal.aborted) callbacks.exited({ code: child.exitCode, signal: child.signalCode, error, stderr: stderr.trim() })
      }
      signal.removeEventListener('abort', close)
      close()
    }
  } finally {
    await stop()
  }
}
