import { renderToString } from 'katex'
import type MarkdownIt from 'markdown-it'
import { h, type ComponentChildren } from 'preact'
import { useMemo } from 'preact/hooks'

// An unfinished formula must leave the next formula and Markdown intact.
function closing(src: string, start: number, end: number, close: string) {
  for (let i = start; i < end; i++) {
    if (src.startsWith(close, i)) return i
    if (src[i] === '\n' || src[i] === '`' || src.startsWith('\\(', i) || src.startsWith('\\[', i)) return -1
    if (src[i] === '\\') i++
  }
  return end
}

export function math(md: MarkdownIt) {
  md.block.ruler.before('fence', 'math_block', (state, start, end, silent) => {
    const { src, bMarks, eMarks, tShift, sCount, blkIndent } = state
    const pos = bMarks[start] + tShift[start]
    const open = src.slice(pos, pos + 2)
    if (open !== '$$' && open !== '\\[' || sCount[start] - blkIndent >= 4) return false
    const close = open === '$$' ? '$$' : '\\]'
    for (let line = start; line < end; line++) {
      const from = line === start ? pos + 2 : bMarks[line] + tShift[line]
      if (sCount[line] < blkIndent || state.isEmpty(line) || src.startsWith('~~~', from)) return false
      const at = closing(src, from, eMarks[line], close)
      if (at === eMarks[line]) continue
      if (at < 0 || state.skipSpaces(at + 2) !== eMarks[line]) return false
      if (silent) return true
      state.line = line + 1
      const token = state.push('math_block', 'math', 0)
      token.map = [start, state.line]
      token.content = state.getLines(start, state.line, blkIndent, false).trim()
      return true
    }
    return false
  }, { alt: ['paragraph', 'reference', 'blockquote', 'list'] })

  md.inline.ruler.before('escape', 'math_inline', (state, silent) => {
    if (silent || 'linkLevel' in state && state.linkLevel) return false
    const { src, pos, posMax, pending } = state
    if (src[pos] !== '$' && src[pos] !== '\\') return false
    const open = src[pos] === '$' && src[pos + 1] !== '$' ? '$' : src.slice(pos, pos + 2)
    if (open !== '$' && open !== '$$' && open !== '\\(' && open !== '\\[') return false
    const start = pos + open.length
    if (open === '$' && /\s/.test(src[start])) return false
    // Chats about code name variables: $HOME/$USER and ${a}-${b} are not formulas.
    const close = open === '\\(' ? '\\)' : open === '\\[' ? '\\]' : open
    const at = closing(src, start, posMax, close)
    if (at <= start || at >= posMax || open === '$' && (/\s/.test(src[at - 1]) || /[\w{]/.test(src[at + 1] ?? ''))) {
      // Markdown's escape rule would remove the backslash while streaming.
      state.pending += open
      state.pos = start
      return true
    }
    const raw = src.slice(pos, at + close.length)
    // A price before a link must not pair with a dollar in its label or URL.
    const bracket = raw.indexOf('[', open.length)
    if (bracket >= 0 && md.helpers.parseLinkLabel(state, pos + bracket) >= at) return false
    const text = pending + raw
    if (md.options.linkify && md.linkify.pretest(text) && md.linkify.match(text)?.some(link =>
      link.index < pending.length && link.lastIndex > pending.length || link.lastIndex === text.length)) return false
    state.pos += raw.length
    const block = open === '$$' || open === '\\['
    state.push(block ? 'math_block' : 'math_inline', 'math', 0).content = raw
    return true
  })
}

const tags = new Set(['math', 'semantics', 'mrow', 'mi', 'mn', 'mo', 'mtext', 'mspace', 'mfrac', 'msqrt', 'mroot',
  'msub', 'msup', 'msubsup', 'mover', 'munder', 'munderover', 'mtable', 'mtr', 'mtd', 'mlabeledtr', 'menclose',
  'mstyle', 'mpadded', 'mphantom'])
const attrs = new Set(['display', 'displaystyle', 'scriptlevel', 'mathvariant', 'accent', 'accentunder', 'fence',
  'largeop', 'stretchy', 'separator', 'lspace', 'rspace', 'minsize', 'maxsize', 'linethickness', 'width', 'height',
  'depth', 'voffset', 'notation', 'columnalign', 'columnspacing', 'columnlines', 'rowspacing', 'rowlines'])

function copy(node: Node): ComponentChildren {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent
  if (!(node instanceof Element) || !tags.has(node.localName)) return null
  const props: Record<string, string> = {}
  for (const attr of node.attributes) if (attrs.has(attr.name)) props[attr.name] = attr.value
  return h(node.localName, props, Array.from(node.childNodes, copy))
}

export function typeset(source: string, block: boolean) {
  if (source.length > 5000) return
  try {
    return renderToString(source, { output: 'mathml', displayMode: block, throwOnError: true,
      trust: false, strict: 'ignore', maxExpand: 200, maxSize: 10 })
  } catch { return }
}

export function Formula({ raw, block }: { raw: string; block: boolean }) {
  const size = !block && raw[0] === '$' ? 1 : 2
  const source = raw.slice(size, -size)
  const content = useMemo(() => {
    const result = typeset(source, block)
    const root = result && new DOMParser().parseFromString(result, 'application/xml').querySelector('math')
    return root && copy(root)
  }, [source, block])
  const body = content || <code>{raw}</code>
  return block ? <span class="math" role="group" aria-label={source} tabIndex={0}>{body}</span> : body
}
