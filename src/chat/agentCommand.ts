import { readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, resolve } from 'node:path'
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
    model: flag(/(?<!python[\d.]*)[\s(](?:--model|-m)[ =]["']?([\w.:[\]/-]+)/),
    effort: flag(/model_reasoning_effort\s*=\s*\\?["']?(\w+)/) ?? flag(/\s--effort[ =]["']?(\w+)/)
  }
}

/** How many new Codex runs a command names. A loop can start any number. */
export function codexRuns(command: string) {
  if (/\b(?:for|while|until|xargs|parallel)\b/.test(command)) return Infinity
  // A resumed run goes on in its old log.
  return [...(command + ' ').matchAll(new RegExp(clis[0][1].source + String.raw`(?!\s*resume\s)`, 'g'))].length
}

const word = /(?:"[^"]*"|'[^']*'|[^\s;&|()<>"'])+/.source
const position = String.raw`(?:^|[;&|(\n{]|-\w*c\s+["'])\s*(?:(?:\w+=(?:${word})?|nohup|setsid|exec|time|env|then|do|else|timeout(?:\s+-\S+)*\s+\d\S*)\s+)*`
const steps = new RegExp(position + String.raw`(?:cd\s+(?<folder>${word})|(?:(?<shell>(?:[^\s;&|()<>"']*\/)?(?:ba|z|da)?sh)\s+(?:-[abd-mo-z]+\s+)*(?!-)|(?=["']?(?:\.{0,2}|~|[a-zA-Z]:)\/))(?<file>${word})(?<args>(?:(?:[ \t]|\\\n)+${word})*))`, 'g')
const bare = (text: string) => text.replace(/["']/g, '')

function readScript(path: string, shell: boolean) {
  // Only looking at a network path can already send the sign-in of the user to that server.
  if (!isAbsolute(path) || /^[\\/]{2}/.test(path)) return
  try {
    const info = statSync(path)
    if (!info.isFile() || info.size > 65536) return
    const text = readFileSync(path, 'utf8')
    if (shell || /^#!.*\b(?:ba|z|da)?sh\b/.test(text)) return text.replace(/^\s*#.*$/gm, '')
  } catch { /* not there, or not readable */ }
}

/** The command followed by the shell scripts that it runs, with their arguments. Returns nothing if no script starts an agent CLI. */
export function withScripts(command: string, cwd: string, depth = 3): string | undefined {
  const found: string[] = []
  let folder = cwd
  const at = (path: string) => {
    const full = bare(path).replace(/^~(?=\/|$)/, homedir())
    return folder || isAbsolute(full) ? resolve(folder, full) : ''
  }
  for (const { groups } of expand(command).matchAll(steps)) {
    if (groups!.folder) { folder = at(groups!.folder); continue }
    const text = readScript(at(groups!.file), !!groups!.shell)
    if (!text) continue
    const args = (groups!.args.match(new RegExp(word, 'g')) ?? []).map(bare)
    const script = text.replace(/\$(?:([1-9@*])|\{([1-9@*])(?::?-([^}]*))?\})/g, (_, a, b, normal = '') =>
      (/\d/.test(a ?? b) ? args[(a ?? b) - 1] : args.join(' ')) || normal)
    const full = (depth > 1 ? withScripts(script, folder, depth - 1) : undefined) ?? (agentCommand(script) && script)
    if (full) found.push(full)
  }
  return found.length ? [command, ...found].join('\n') : undefined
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
