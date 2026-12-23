import { dirname, relative, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { safePath } from '../../core/safePath'
import type { Attachment, FileAttachment } from '../protocol'
import type { PromptAttachments } from '../session'

export async function prepare(cwd: string, values: Attachment[], image: boolean, picked?: ReadonlyMap<string, string>) {
  const { labels, blocks }: PromptAttachments = { labels: [], blocks: [] }
  for (const value of values) {
    if (value.type === 'image') {
      if (!image) throw Error('image')
      labels.push({ type: 'image', name: value.mimeType })
      blocks.push({ type: 'image', data: value.data, mimeType: value.mimeType })
    } else {
      if (value.open) {
        const { path, range } = value
        // The file can be gone by now. It only helps to understand the message.
        if (!await safePath(path, cwd, [])) continue
        labels.push({ type: 'file', name: path + lines(range), open: true })
        blocks.push({ type: 'text', text: '\n\n(In my editor, may not be related: ' + JSON.stringify(path) +
          (range ? ', lines ' + range.start + '-' + range.end + ' selected' : '') + ')' })
        continue
      }
      const target = value.key ? picked?.get(value.key) : value.path
      const path = target && await safePath(target, value.key ? dirname(target) : cwd, [])
      if (!path) throw Error('file')
      const url = pathToFileURL(path)
      const { range } = value
      if (range) url.hash = 'L' + range.start + '-L' + range.end
      const name = value.path + lines(range)
      labels.push({ type: 'file', name })
      blocks.push({ type: 'resource_link', uri: url.href, name })
    }
  }
  return { labels, blocks }
}

const lines = (range?: { start: number; end: number }) => range ? ':' + range.start + (range.end > range.start ? '-' + range.end : '') : ''

export function file(cwd: string, path: string): FileAttachment {
  return { type: 'file', path: relative(cwd, path).split(sep).join('/') }
}

/** The lines of a range, counted from 1. A range that ends before the first character of a line does not include that line. */
export function lineRange({ start, end }: { start: { line: number }; end: { line: number; character: number } }) {
  return { start: start.line + 1, end: end.line > start.line && !end.character ? end.line : end.line + 1 }
}

// Literal substring search, including path fragments. Narrow the glob first so
// a match beyond the first thousand files in a large workspace is reachable.
export function searchPattern(query: string) {
  const parts = query.split('/')
  const literal = parts.map(part => part.replace(/[*?{},[\]]/g, '[$&]')
    .replace(/[a-z]/gi, c => '[' + c.toLowerCase() + c.toUpperCase() + ']'))
  if (!query) return '**/*'
  const pattern = '**/*' + literal.join('/') + '*'
  return '{' + pattern + ',' + pattern + '/**}'
}

export function excludePattern(...settings: Record<string, unknown>[]) {
  const patterns = new Set(['**/node_modules/**'])
  for (const rules of settings) {
    for (const [pattern, enabled] of Object.entries(rules)) {
      // VS Code glob alternatives cannot be nested.
      if (enabled !== true || !pattern) continue
      const group = /^([^{}]*)\{([^{}]+)\}([^{}]*)$/.exec(pattern)
      if (group) {
        for (const part of group[2].split(',')) patterns.add(group[1] + part + group[3])
      } else if (!/[{}]/.test(pattern)) patterns.add(pattern.replaceAll(',', '[,]'))
    }
  }
  return patterns.size === 1 ? '**/node_modules/**' : '{' + [...patterns].join(',') + '}'
}
