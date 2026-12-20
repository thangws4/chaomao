import { contexts, send, socket } from './cdp.mjs'

try {
  for (const session of new Set(contexts.map(c => c.sessionId))) {
    await send('HeapProfiler.collectGarbage', {}, session)
  }
} finally { socket.close() }
