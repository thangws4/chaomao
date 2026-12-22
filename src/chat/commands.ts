import type { Header, Strings } from './protocol'

const local = ['help', 'model', 'mode', 'sessions', 'new', 'agent', 'plugins'] as const
export type LocalCommand = typeof local[number]
export type Command = { name: string; description: string; action?: LocalCommand }

// Only a command token at the start of the draft. Paths, Markdown and prose
// containing a slash stay ordinary prompt text.
const token = /^\/([$\p{L}\p{N}_-][\p{L}\p{N}_:.-]*)(?=\s|$)/u
export function commandQuery(text: string) {
  if (text === '/') return ''
  const match = token.exec(text)
  if (match?.[0] === text) return match[1]
}

export function route(text: string, commands: Header['commands'] = []): LocalCommand | 'prompt' | 'unknown' {
  const match = token.exec(text)
  if (!match) return text.trimEnd() === '/' ? 'unknown' : 'prompt'
  // The Claude CLI calls it /plugin, and does not offer it here.
  const action = local.find(name => name === (match[1] === 'plugin' ? 'plugins' : match[1]))
  if (action && !text.slice(match[0].length).trim()) return action
  return commands.some(c => c.name === match[1]) ? 'prompt' : 'unknown'
}

export function commandList(strings: Strings, commands: Header['commands'] = [], query = '') {
  const available = new Map<string, string>()
  for (const { name, description } of commands) {
    if (name && commandQuery('/' + name) === name && !available.has(name)) available.set(name, description)
  }
  const list: Command[] = local.map(action => {
    const extra = available.get(action)
    available.delete(action)
    const description = strings.actions[action] + (extra === undefined ? '' : ' · ' + strings.withArgs + (extra ? ' · ' + extra : ''))
    return { name: '/' + action, description, action }
  })
  for (const [name, description] of available) list.push({ name: '/' + name, description: description || strings.sessionCommands })
  return list.filter(c => c.name.slice(1).toLowerCase().startsWith(query.toLowerCase()))
}
