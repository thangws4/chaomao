// esbuild.mjs adds this to the Claude adapter. Hooks are functions, so the client cannot send them through ACP.
interface Peer { request(method: string, params: unknown, options?: { cancellationSignal?: AbortSignal }): Promise<unknown> }
interface HookInput { hook_event_name: string; tool_name?: string; tool_input?: unknown }
interface Matcher { matcher?: string; hooks: ((input: HookInput, id: string | undefined, options: { signal: AbortSignal }) => Promise<unknown>)[]; timeout?: number }
interface Options { hooks?: Record<string, Matcher[] | undefined> }

/** Lets the extension save a file before Claude uses it, and tell Claude what its edit broke. */
export function withEditorHooks(options: Options | undefined, peer: Peer) {
  const hook = (event: 'before' | 'after', matcher: string): Matcher => ({ matcher, timeout: 10, hooks: [async (input, _, { signal }) => {
    const { file_path: path } = (input.tool_input ?? {}) as { file_path?: unknown }
    // A file tool must also work when the extension does not answer.
    const answer = await peer.request('chaomao/tool', { event, path, edits: input.tool_name !== 'Read' }, { cancellationSignal: signal }).catch(() => undefined)
    const { context } = (answer ?? {}) as { context?: string }
    return context ? { hookSpecificOutput: { hookEventName: input.hook_event_name, additionalContext: context } } : {}
  }] })
  return { ...options, hooks: { ...options?.hooks,
    PreToolUse: [...options?.hooks?.PreToolUse ?? [], hook('before', 'Read|Edit|Write')],
    PostToolUse: [...options?.hooks?.PostToolUse ?? [], hook('after', 'Edit|Write')] } }
}
