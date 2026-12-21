import type { Change } from 'diff'
import { validPreview, type DiffPreview } from './validation'

export function displayText(text: string) {
  return text.replace(/\b(?:ghp_|sk-|ya29\.|AIza|GOCSPX-|eyJ)[\w./+=-]+/g, '[redacted]')
}

// Filter both complete versions before selecting lines. Preserve line breaks
// so that redactions never shift the coordinates supplied by diffLines.
function safeLines(text: string) {
  return displayText(text)
    .replace(/-----BEGIN [^-\r\n]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-\r\n]*PRIVATE KEY-----|$)/g,
      block => block.replace(/[^\r\n]+/g, '[redacted]'))
    .replace(/(?:\bbearer\s+|(?:token|password|secret|api[_-]?key)["']?\s*[:=]\s*)[^\r\n]+/gi,
      match => match.replace(/[^\r\n]+/g, '[redacted]'))
    .split(/\r?\n/)
}

export function preview(changes: Change[], before: string, after: string) {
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
      const text = (change.removed ? old : next)[line - 1]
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
