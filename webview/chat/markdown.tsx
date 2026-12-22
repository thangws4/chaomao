import MarkdownIt from 'markdown-it'
import type Token from 'markdown-it/lib/token.mjs'
import hljs from 'highlight.js/lib/core'
import bash from 'highlight.js/lib/languages/bash'
import css from 'highlight.js/lib/languages/css'
import diff from 'highlight.js/lib/languages/diff'
import go from 'highlight.js/lib/languages/go'
import javascript from 'highlight.js/lib/languages/javascript'
import json from 'highlight.js/lib/languages/json'
import python from 'highlight.js/lib/languages/python'
import rust from 'highlight.js/lib/languages/rust'
import sql from 'highlight.js/lib/languages/sql'
import typescript from 'highlight.js/lib/languages/typescript'
import xml from 'highlight.js/lib/languages/xml'
import yaml from 'highlight.js/lib/languages/yaml'
import { h, type ComponentChildren } from 'preact'
import { useMemo } from 'preact/hooks'
import { fileLinks } from '../../src/core/links'
import { send, t } from './common'
import { Diagram } from './diagram'
import { Glyph } from './glyph'
import { ImagePreview } from './image'
import { target } from './links'

for (const [name, grammar] of Object.entries({ bash, css, diff, go, javascript, json, python, rust, sql, typescript, xml, yaml })) {
  hljs.registerLanguage(name, grammar)
}

const md = new MarkdownIt({ html: false, linkify: true })
md.validateLink = href => !!target(href)
const tags = new Set(['p','ul','ol','li','blockquote','em','strong','s','table','thead','tbody','tr','th','td',
  'h1','h2','h3','h4','h5','h6'])

// A button is always an inline block, so a long path in it cannot wrap with the text around it.
export function Link({ tab, value, children }: { tab: string; value: string; children: ComponentChildren }) {
  const open = () => send({ type: 'link', tab, value })
  return <span role="link" tabIndex={0} class="link" title={value} onClick={open} onKeyDown={e => {
    if (e.key === 'Enter' && !e.repeat) { e.preventDefault(); open() }
  }}>{children}</span>
}

// Paths may wrap after a slash, so a narrow table column does not cut through a name.
const breaks = (path: string) => path.split(/(?<=\/)/).flatMap((part, i) => i ? [<wbr/>, part] : [part])

export function Text({ tab, text }: { tab: string; text: string }) {
  const links = fileLinks(text)
  return <>{links.map(({ start, value }, index) => <>
    {text.slice(links[index - 1]?.end ?? 0, start)}<Link tab={tab} value={value}>{breaks(value)}</Link>
  </>)}{text.slice(links.at(-1)?.end ?? 0)}</>
}

function highlight(code: string, language: string) {
  if (!language || code.length > 50000 || !hljs.getLanguage(language)) return code
  const result = hljs.highlight(code, { language }).value
  // Only retain text and syntax scopes. No markup or attributes from the
  // agent are inserted in the webview, including in highlighted code.
  const spans = (node: Node): ComponentChildren => Array.from(node.childNodes, child =>
    child instanceof HTMLSpanElement ? <span class={child.className}>{spans(child)}</span> : child.textContent)
  return spans(new DOMParser().parseFromString('<div>' + result + '</div>', 'text/html').body.firstChild!)
}

function Code({ tab, text, language }: { tab: string; text: string; language: string }) {
  const content = useMemo(() => highlight(text, language), [text, language])
  return <section class="code">
    <div class="toolbar"><small>{language || t.code}</small>
      <button class="insert" disabled={!text || text.length > 100000} title={t.insert} aria-label={t.insert}
        onClick={() => send({ type: 'insert', tab, text })}><Glyph name="insert"/></button>
      <button class="copy" title={t.copy} disabled={!text || text.length > 100000}
        onClick={() => send({ type: 'copy', tab, text })}>{t.copy}</button>
    </div>
    <pre tabIndex={0}><code>{content}</code></pre>
  </section>
}

function Chart({ tab, text, streaming }: { tab: string; text: string; streaming: boolean }) {
  if (streaming) return <Code tab={tab} text={text} language="mermaid"/>
  return <section class="chart">
    <Diagram text={text} title={t.diagram} failed={t.invalidDiagram}/>
    <details><summary>{t.diagramSource}</summary><Code tab={tab} text={text} language="mermaid"/></details>
  </section>
}

function nodes(tokens: Token[], tab: string, streaming: boolean, insideLink = false) {
  let cursor = 0
  function group(inLink: boolean): ComponentChildren[] {
    const result: ComponentChildren[] = []
    while (cursor < tokens.length) {
      const token = tokens[cursor++]
      const { tag, type, content, nesting } = token
      if (nesting === -1) break
      if (nesting === 1) {
        const start = cursor
        const children = group(inLink || type === 'link_open')
        if (type === 'link_open') {
          const value = target(token.attrGet('href') ?? '')
          result.push(value ? <Link tab={tab} value={value}>{children}</Link> : children)
        } else if (token.hidden || !tags.has(tag)) result.push(children)
        else {
          const long = tag === 'td' && tokens[start].content.length > 32
          const element = h(tag, tag === 'ol' ? { start: token.attrGet('start') ?? 1 } : long ? { class: 'long' } : {}, children)
          result.push(tag === 'table' ? <div class="table" tabIndex={0}>{element}</div> : element)
        }
        continue
      }
      switch (type) {
        case 'inline': result.push(nodes(token.children ?? [], tab, streaming, inLink)); break
        case 'image': {
          const label = content || t.image
          const path = token.attrGet('src') ?? ''
          const value = target(path)
          if (!inLink && value && !/^https?:\/\//i.test(value) && /\.(?:png|jpe?g|webp|gif)$/i.test(path))
            result.push(<ImagePreview key={cursor + ':' + path} tab={tab} path={path} label={label}/>)
          else result.push(!inLink && /^https?:\/\//i.test(path) && value
            ? <Link tab={tab} value={value}>{label}</Link> : label)
          break
        }
        case 'softbreak': result.push('\n'); break
        case 'hardbreak': result.push(<br/>); break
        case 'hr': result.push(<hr/>); break
        case 'code_inline': result.push(<code>{inLink ? content : <Text text={content} tab={tab}/>}</code>); break
        case 'fence': case 'code_block': {
          const language = token.info.trim().split(/\s/)[0].slice(0, 40)
          result.push(type === 'fence' && language.toLowerCase() === 'mermaid'
            ? <Chart key={cursor} {...{ tab, streaming }} text={content}/>
            : <Code tab={tab} text={content} language={language}/>)
          break
        }
        case 'text': result.push(inLink ? content : <Text tab={tab} text={content}/>); break
        default: result.push(content)
      }
    }
    return result
  }
  return group(insideLink)
}

export function Markdown({ tab, text, streaming }: { tab: string; text: string; streaming: boolean }) {
  return <div class="markdown">{useMemo(() => nodes(md.parse(text, {}), tab, streaming), [tab, text, streaming])}</div>
}
