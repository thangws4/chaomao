import type { Attachment, FileAttachment } from './protocol'

type Lines = FileAttachment['range']
export const lines = (range: Lines) => range ? ':' + range.start + (range.end > range.start ? '-' + range.end : '') : ''
/** How a message names a file of the project, after the @. */
export const mentionName = ({ path, range }: FileAttachment) => path + lines(range)
/** Files outside the project and images have no path that the agent could follow, so they stay above the text. */
export const canMention = (a: Attachment): a is FileAttachment => a.type === 'file' && !a.key && !a.open

/** The places in a text that name one of the files, in order. Without files, a text has no mentions. */
export function mentions(text: string, names: Iterable<string>) {
  // The longest name first, so that "a b.md" wins over "a".
  const all = [...new Set(names)].filter(name => name && text.includes('@' + name)).sort((a, b) => b.length - a.length)
  if (!all.length) return []
  const pattern = new RegExp('(?<![^\\s([{"\'])@(' + all.map(name => name.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&')).join('|') +
    ')(?![\\p{L}\\p{M}\\p{N}_/-]|[.:][\\p{L}\\p{N}_])', 'gu')
  return Array.from(text.matchAll(pattern), match => ({ name: match[1], start: match.index, end: match.index + match[0].length }))
}

/** The files that a sent message names in its text, to send the message again. */
export function mentionedFiles(text: string, labels: { type: string; name: string; open?: true; key?: string }[]): FileAttachment[] {
  const found = new Set(mentions(text, labels.flatMap(a => a.type === 'file' && !a.open && !a.key ? [a.name] : [])).map(m => m.name))
  return [...found].map(name => {
    const [, path, start, end] = /^(.+?)(?::(\d+)(?:-(\d+))?)?$/.exec(name)!
    return { type: 'file', path, ...(start && { range: { start: Number(start), end: Number(end ?? start) } }) }
  })
}

/** A CLI repeats each file as a link after the message. Links to files that the text already names become labels again. */
export function replayed(text: string) {
  const attachments: { type: 'file'; name: string }[] = []
  for (;;) {
    const link = /\s*\[@[^\]\n]*\]\(file:\/\/([^\s()#]+)(?:#L(\d+)-L(\d+))?\)\s*$/.exec(text)
    if (!link) break
    const [, url, start, end] = link
    let path
    try { path = decodeURIComponent(url) } catch { break }
    const before = text.slice(0, link.index)
    const range = lines(start ? { start: Number(start), end: Number(end) } : undefined)
    const parts = path.split('/').filter(Boolean)
    const name = parts.map((_, i) => parts.slice(i).join('/') + range).find(name => mentions(before, [name]).length)
    if (!name) break
    text = before
    attachments.unshift({ type: 'file', name })
  }
  return { text, attachments }
}
