import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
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

/** Every Codex home that a command names, or the default one. */
export function codexHomes(command: string, home = homedir()) {
  const named = [...command.matchAll(/\bCODEX_HOME=(?:"([^"]+)"|'([^']+)'|([^\s;&|]+))/g)]
    .map(m => (m[1] ?? m[2] ?? m[3]).replace(/^(?:~|\$HOME|\$\{HOME\})(?=\/|$)/, home).replace(/\/+$/, '')).filter(isAbsolute)
  return named.length ? [...new Set(named)] : [join(home, '.codex')]
}

/** The first absolute file that receives the output of a command. */
export function redirect(command: string) {
  const match = /(?<![0-9&<])>{1,2}\s*(?:"([^"$`]+)"|'([^']+)'|([^\s;&|)$`"']+))/g
  for (const [, a, b, c] of command.matchAll(match)) {
    const file = a ?? b ?? c
    if (isAbsolute(file) && !file.startsWith('/dev/')) return file
  }
}
