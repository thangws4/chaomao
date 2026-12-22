import { join } from 'node:path'
import type { Account, ProviderId } from './types'

export type Env = Record<string, string | null>

const overrides = {
  claude: ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN',
    'ANTHROPIC_PROFILE', 'ANTHROPIC_CONFIG_DIR', 'CLAUDE_SECURESTORAGE_CONFIG_DIR'],
  codex: ['OPENAI_API_KEY', 'CODEX_API_KEY', 'CODEX_ACCESS_TOKEN', 'CODEX_SQLITE_HOME'],
  antigravity: ['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'AGY_ADC_AUTH',
    'GOOGLE_APPLICATION_CREDENTIALS', 'AGY_CLI_FORCE_FILE_TOKEN_STORAGE']
} satisfies Record<ProviderId, string[]>

export function inheritedOverrides(env: NodeJS.ProcessEnv) {
  const keys = new Set([...Object.values(overrides).flat(), 'CLAUDE_CONFIG_DIR', 'CODEX_HOME'])
  return Object.keys(env).filter(key => keys.has(key.toUpperCase()) && env[key])
}

// Include the launcher and hook variables inherited by VS Code from Orca.
// Use names only. Explicit account and adapter values take precedence.
function launcherOverrides(): Env {
  return Object.fromEntries(Object.keys(process.env)
    .filter(key => /^(?:ORCA(?:_|$)|ASTRA_CODEX_HOME$|CLAUDECODE$|VSCODE_|ELECTRON_|GDK_BACKEND$|CHROME_DESKTOP$)/i.test(key) ||
      /^(?:APP_SERVER_LOGS|CLAUDE_AGENT_LOGS|CLAUDE_AGENT_ACP_PROTOCOL|DEFAULT_AUTH_REQUEST|CODEX_CONFIG|MODEL_PROVIDER|INITIAL_AGENT_MODE|DISABLE_MCP_CONFIG_FILTERING)$/i.test(key) ||
      /^CLAUDE_CODE_(?:PLUGIN_DIRS|SSE_PORT|EXECUTABLE|REMOTE|SESSION_ID)$/i.test(key) ||
      /^CODEX_(?:MANAGED_.*|PATH|THREAD_ID|SESSION_ID|TOOL_CALL_ID|VERSION|CI)$/i.test(key))
    .map(key => [key, null]))
}

export function accountEnv(account: Account, target: 'shell' | 'process' = 'shell'): Env {
  const env: Env = { ...launcherOverrides(), CLAUDE_CONFIG_DIR: null, CLAUDE_SECURESTORAGE_CONFIG_DIR: null, CODEX_HOME: null }
  for (const key of overrides[account.provider]) env[key] = null
  if (account.isSystemDefault) return env

  const home = account.homeDir
  if (!home) throw new Error('Missing isolated home folder')
  switch (account.provider) {
    case 'claude': env.CLAUDE_CONFIG_DIR = home; break
    case 'codex': env.CODEX_HOME = home; break
    case 'antigravity':
      if (target === 'process') Object.assign(env, {
        HOME: home, XDG_CONFIG_HOME: join(home, '.config'),
        XDG_DATA_HOME: join(home, '.local', 'share'), XDG_CACHE_HOME: join(home, '.cache'),
        XDG_STATE_HOME: join(home, '.local', 'state'), AGY_CLI_FORCE_FILE_TOKEN_STORAGE: '1'
      })
  }
  return env
}

export function processEnv(patch: Env, base = process.env, windows = process.platform === 'win32') {
  const env = { ...base }
  for (const [key, value] of Object.entries(patch)) {
    if (windows) {
      for (const name of Object.keys(env)) {
        if (name.toUpperCase() === key.toUpperCase()) delete env[name]
      }
    }
    if (value === null) delete env[key]
    else env[key] = value
  }
  return env
}

// Xóa override trước khi áp dụng patch tường minh của adapter.
export function childEnv(patch: Env) {
  const clear = Object.fromEntries(inheritedOverrides(process.env).map(name => [name, null]))
  return processEnv({ ...clear, ...launcherOverrides(), ...patch })
}
