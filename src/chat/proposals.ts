import { MCP_PROTOCOL_VERSION, McpOverAcpProvider, type ClientContext } from '@agentclientprotocol/sdk/unstable'
import { validProposal, type Proposal } from './validation'

const setting = { type: 'string', minLength: 1, maxLength: 100 }
const tools = [{
  name: 'propose_task',
  description: 'Propose one task for another agent. Choose the account, model and effort yourself: call list_agents first, match the model and ' +
    'effort to the difficulty of the task, and prefer an account with usage left. A task on a Codex account is read-only and starts at once. ' +
    'Any other task waits until the user starts it. The reply says whether the result comes back to you or only goes to the user.',
  inputSchema: {
    type: 'object', additionalProperties: false, required: ['title', 'task'],
    properties: {
      title: { type: 'string', minLength: 1, maxLength: 80 },
      task: { type: 'string', minLength: 1, maxLength: 8000 },
      account: { ...setting, description: 'Account ID from list_agents.' },
      model: { ...setting, description: 'Model ID of the account\'s provider from list_agents.' },
      effort: { ...setting, description: 'Effort ID of the account\'s provider from list_agents.' }
    }
  }
}, {
  name: 'read_task',
  description: 'Read the state and the answer of a task that you proposed. You rarely need it: a finished task arrives as a message.',
  inputSchema: { type: 'object', additionalProperties: false, required: ['id'], properties: { id: { type: 'string', maxLength: 64 } } },
  annotations: { readOnlyHint: true }
}, {
  name: 'get_problems',
  description: 'List the errors and warnings that VS Code shows for the project, from its language servers and linters. Use it after an edit to ' +
    'check your work. Give a path to see one file or folder.',
  inputSchema: { type: 'object', additionalProperties: false, properties: { path: { type: 'string', minLength: 1, maxLength: 4096 } } },
  annotations: { readOnlyHint: true }
}, {
  name: 'get_open_files',
  description: 'List the files of the project that are open in editor tabs, without their content. Call it only when the user refers to their open ' +
    'files or tabs, or to what they look at.',
  inputSchema: { type: 'object', additionalProperties: false, properties: {} },
  annotations: { readOnlyHint: true }
}, {
  // Without the read-only hint, because the output can hold more than the files of the project.
  name: 'get_terminal_commands',
  description: 'Read the last commands that the user ran in the terminals of VS Code, with exit code and output. Use it when the user refers to ' +
    'something that they ran, such as a failed build or test, instead of running it again. It runs nothing.',
  inputSchema: { type: 'object', additionalProperties: false, properties: {
    filter: { type: 'string', maxLength: 200, description: 'Only commands that contain this text.' },
    limit: { type: 'integer', minimum: 1, maximum: 10, description: 'How many commands, newest first. 3 by default.' } } }
}, {
  name: 'list_agents',
  description: 'List the accounts that can run other agents, with their usage, models and effort levels. Call it before propose_task, and before ' +
    'you run the codex CLI from a shell. To use a Codex account in a shell, put its `shell` value before the command, and pass the model and ' +
    'effort with `-m MODEL -c model_reasoning_effort=EFFORT`.',
  inputSchema: { type: 'object', additionalProperties: false, properties: {} },
  annotations: { readOnlyHint: true }
}]

/** `report` says that the result will come back to the main agent. */
export type ProposalResult = { id: string; state: 'started' | 'pending'; report: boolean } | { error: string }
export interface Team {
  /** Describes the accounts and models as text for the main agent. */
  agents(): string
  propose(task: Proposal): ProposalResult
  read(id: string): string | { error: string }
  /** The problems that VS Code shows for the project, as text. */
  problems(path?: string): string
  openFiles(): string
  terminals(filter?: string, limit?: number): string
}
export interface ProposalSource extends Team {
  active(sessionId: string): boolean
  discovered(): void
}

// One registration per ACP connection. Discovery is sessionless, calls never are.
export function proposals(provider: McpOverAcpProvider, ctx: ClientContext, source: ProposalSource) {
  function call(name: unknown, value: unknown) {
    if (name === 'list_agents') return { text: source.agents() }
    if (name === 'get_problems') {
      const path = value && typeof value === 'object' && 'path' in value ? value.path : undefined
      return path === undefined || (typeof path === 'string' && path.length <= 4096) ? { text: source.problems(path) } : { text: 'Invalid path.', isError: true }
    }
    if (name === 'get_open_files') return { text: source.openFiles() }
    if (name === 'get_terminal_commands') {
      const { filter, limit } = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
      return (filter === undefined || (typeof filter === 'string' && filter.length <= 200)) &&
        (limit === undefined || (Number.isInteger(limit) && Number(limit) >= 1 && Number(limit) <= 10))
        ? { text: source.terminals(filter, limit as number | undefined) } : { text: 'Invalid filter or limit.', isError: true }
    }
    if (name === 'read_task') {
      const id = value && typeof value === 'object' && 'id' in value ? value.id : undefined
      const text = typeof id === 'string' ? source.read(id) : { error: 'Invalid task ID.' }
      return typeof text === 'string' ? { text } : { text: text.error, isError: true }
    }
    const result = name !== 'propose_task' ? { error: 'Unknown tool.' } : validProposal(value) ? source.propose(value) : { error: 'Invalid proposal.' }
    if ('error' in result) return { text: result.error, isError: true }
    return { text: (result.state === 'started' ? 'Started' : 'Pending human approval') + '. Task ID: ' + result.id + '. ' + (result.report
      ? 'The result comes to you as a new message. Do not wait for it: go on with other work, or end your turn.'
      : 'The result goes to the user, not to you.') }
  }
  return provider.registerServer(ctx, {
    name: 'agent_accounts', maxActiveRequests: 4,
    admit(request) {
      if (request.method === 'tools/call' && !source.active(request.requireSession())) request.rejectSession()
    },
    handler({ method, params, signal, sessionId }) {
      if (method === 'server/discover') return { result: {
        supportedVersions: [MCP_PROTOCOL_VERSION], capabilities: { tools: {} },
        ttlMs: 0, cacheScope: 'private', resultType: 'complete'
      } }
      if (method === 'tools/list') {
        source.discovered()
        return { result: { tools, resultType: 'complete' } }
      }
      if (method !== 'tools/call') return { error: { code: -32601, message: 'Unknown method' } }
      const { text, isError = false } = !signal.aborted && sessionId && source.active(sessionId)
        ? call(params?.name, params?.arguments) : { text: 'Proposal unavailable.', isError: true }
      return { result: { resultType: 'complete', isError, content: [{ type: 'text', text }] } }
    }
  })
}
