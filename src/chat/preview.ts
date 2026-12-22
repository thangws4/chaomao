import type { Change } from 'diff'
import { validPreview, type DiffPreview } from './validation'

// Preserve code and paths in free text. Extra filters below apply only to diffs.
export function displayText(text: string) {
  return text.replace(/\b(?:ghp_|sk-|ya29\.|AIza|GOCSPX-|eyJ)[\w./+=-]+/g, '[redacted]')
}

// Filter both complete versions before selecting lines. Preserve line breaks
// so that redactions never shift the coordinates supplied by diffLines.
export function excerpt(text: string) {
  return safeLines(text).join('\n')
}

function safeLines(text: string) {
  return displayText(text)
    .replace(/-----BEGIN [^-\r\n]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-\r\n]*PRIVATE KEY-----|$)/g,
      block => block.replace(/[^\r\n]+/g, '[redacted]'))
    .replace(/\b(?:sk_(?:live|test)_|rk_(?:live|test)_|xox[abprs]-|glpat-|github_pat_|AKIA[0-9A-Z]{12})[\w-]*/g, '[redacted]')
    .replace(/(\/\/[^\s/:@]+:)[^\s/@]+@/g, '$1[redacted]@')
    .replace(/(?:\bbearer\s+|(?:token|password|secret|api[_-]?key)["']?\s*[:=]\s*)[^\r\n]+/gi,
      match => match.replace(/[^\r\n]+/g, '[redacted]'))
    .split(/\r?\n/).map(line => {
      for (const [key] of line.matchAll(/(?<![\w-])[\w-]+["']?[ \t]*[:=]/g)) {
        if (/token|passw(?:or)?d|pwd|secret|api[_-]?key|private[_-]?key|access[_-]?key|credential/i.test(key))
          return '[redacted]'
      }
      return line
    })
}

export function preview(path: string, changes: Change[], before: string, after: string) {
  if (/^(?:\.env.*|.*\.(?:pem|key)|id_rsa.*|\.npmrc|credentials.*)$/i.test(path.split(/[\\/]/).at(-1)!)) return
  const result: DiffPreview = { lines: [], truncated: false }
  const old = safeLines(before), next = safeLines(after)
  let left = 1, right = 1
  for (const [i, change] of changes.entries()) {
    const kind = change.added ? 'add' : change.removed ? 'remove' : 'context'
    const count = change.count
    for (let j = 0; j < count; j++) {
      if (kind === 'context' && !(i && j < 2) && !(i + 1 < changes.length && j >= count - 2)) {
        j = Math.max(j, count - 3)
        continue
      }
      const line = (change.removed ? left : right) + j
      let text = (change.removed ? old : next)[line - 1]
      if (text.length > 240) {
        text = text.slice(0, 240).replace(/[\uD800-\uDBFF]$/, '') + '…'
        result.truncated = true
      }
      result.lines.push({ kind, line, text })
      if (!validPreview(result)) {
        result.lines.pop()
        result.truncated = true
        return result
      }
    }
    if (!change.added) left += count
    if (!change.removed) right += count
  }
  return result
}
