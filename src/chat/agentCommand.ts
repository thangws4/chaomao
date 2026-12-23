import { homedir } from 'node:os'
import { isAbsolute } from 'node:path'
import type { ProviderId } from '../core/types'

const start = /(?:^|[\s;&|("'`])(?:[^\s;&|"'`]*\/)?/.source
const clis: [ProviderId, RegExp][] = [
  ['codex', new RegExp(start + String.raw`codex(?:\s+-\S+(?:[ =](?!exec|review|e\s)\S+)?)*\s+(?:exec|review|e)\s(?!--help)`)],
  ['claude', new RegExp(start + String.raw`claude\s(?:[^;&|\n]*\s)?(?:-p|--print)(?=\s|$)`)],
  ['antigravity', new RegExp(start + String.raw`agy\s(?:[^;&|\n]*\s)?(?:-p|--print|--prompt)(?=\s|$)`)]
]

/** The agent CLI that a shell command starts, with the settings that the command names. */
export function agentCommand(command: string) {
  const provider = clis.find(([, pattern]) => pattern.test(command + ' '))?.[0]
  if (!provider) return
  const flag = (pattern: RegExp) => pattern.exec(command)?.[1]
  return {
    provider,
    model: flag(/\s(?:--model|-m)[ =]["']?([\w.:[\]/-]+)/),
    effort: flag(/model_reasoning_effort\s*=\s*\\?["']?(\w+)/) ?? flag(/\s--effort[ =]["']?(\w+)/)
  }
}

/** Puts the values in place of the variables that the command sets itself, such as `W=/src; codex exec -C $W/app`. */
export function expand(command: string, home = homedir()) {
  const values = new Map<string, string | undefined>([['HOME', home]])
  for (const [, name, a, b, c] of command.matchAll(/(?<![\w$-])(\w+)=(?:"([^"]*)"|'([^']*)'|([^\s;&|]*))/g)) {
    const value = a ?? b ?? c
    // A variable with several values can mean any of them.
    values.set(name, values.has(name) && values.get(name) !== value ? undefined : value)
  }
  for (const [, name] of command.matchAll(/\bfor\s+(\w+)\s+in\b/g)) values.set(name, undefined)
  const fill = (text: string) => text.replace(/\$(?:(\w+)|\{(\w+)\})/g, (all, a, b) => values.get(a ?? b) ?? all)
  // A value can name another variable.
  return fill(fill(command))
}

const homeNames = { codex: 'CODEX_HOME', claude: 'CLAUDE_CONFIG_DIR' }
/** Every account folder that a command names. Without a name it is `normal`. The list is empty if the name cannot be read. */
export function agentHomes(command: string, provider: 'codex' | 'claude', normal: string, home = homedir()) {
  const named = [...expand(command, home).matchAll(new RegExp('\\b' + homeNames[provider] + `=(?:"([^"]+)"|'([^']+)'|([^\\s;&|]+))`, 'g'))]
    .map(m => (m[1] ?? m[2] ?? m[3]).replace(/^~(?=\/|$)/, home).replace(/\/+$/, ''))
  return named.length ? [...new Set(named)].filter(path => isAbsolute(path) && !path.includes('$')) : [normal]
}

/** The first absolute file that receives the output of a command. */
export function redirect(command: string) {
  const match = /(?<![0-9&<])>{1,2}\s*(?:"([^"$`]+)"|'([^']+)'|([^\s;&|)$`"']+))/g
  for (const [, a, b, c] of command.matchAll(match)) {
    const file = a ?? b ?? c
    if (isAbsolute(file) && !file.startsWith('/dev/')) return file
  }
}
