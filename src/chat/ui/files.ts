import { relative, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { safePath } from '../../core/safePath'
import type { Attachment, FileAttachment } from '../protocol'
import type { PromptAttachments } from '../session'

export async function prepare(cwd: string, values: Attachment[], image: boolean) {
  const { labels, blocks }: PromptAttachments = { labels: [], blocks: [] }
  for (const value of values) {
    if (value.type === 'image') {
      if (!image) throw Error('image')
      labels.push({ type: 'image', name: value.mimeType })
      blocks.push({ type: 'image', data: value.data, mimeType: value.mimeType })
    } else {
      const path = await safePath(value.path, cwd, [])
      if (!path) throw Error('file')
      const url = pathToFileURL(path)
      const { range } = value
      if (range) url.hash = 'L' + range.start + '-L' + range.end
      const name = value.path + (range ? ':' + range.start + '-' + range.end : '')
      labels.push({ type: 'file', name })
      blocks.push({ type: 'resource_link', uri: url.href, name })
    }
  }
  return { labels, blocks }
}

export function file(cwd: string, path: string): FileAttachment {
  return { type: 'file', path: relative(cwd, path).split(sep).join('/') }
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
