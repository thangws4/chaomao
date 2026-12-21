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
import { Icon, send, t } from './common'
import { target } from './links'

for (const [name, grammar] of Object.entries({ bash, css, diff, go, javascript, json, python, rust, sql, typescript, xml, yaml })) {
  hljs.registerLanguage(name, grammar)
}

const md = new MarkdownIt({ html: false, linkify: true })
md.validateLink = href => !!target(href)
const tags = new Set(['p','ul','ol','li','blockquote','em','strong','s','table','thead','tbody','tr','th','td',
  'h1','h2','h3','h4','h5','h6'])

export function Link({ tab, value, children }: { tab: string; value: string; children: ComponentChildren }) {
  return <button class="link" title={value} onClick={() => send({ type: 'link', tab, value })}>{children}</button>
}

export function Text({ tab, text }: { tab: string; text: string }) {
  const links = fileLinks(text)
  return <>{links.map(({ start, value }, index) => <>
    {text.slice(links[index - 1]?.end ?? 0, start)}<Link tab={tab} value={value}>{value}</Link>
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
      <button title={t.copy} aria-label={t.copy} disabled={!text || text.length > 100000} onClick={() => send({ type: 'copy', tab, text })}>
        <Icon name="copy"/><span>{t.copy}</span></button>
      <button disabled={!text || text.length > 100000} title={t.insert} aria-label={t.insert}
        onClick={() => send({ type: 'insert', tab, text })}><Icon name="insert"/><span>{t.insert}</span></button>
    </div>
    <pre tabIndex={0}><code>{content}</code></pre>
  </section>
}

function nodes(tokens: Token[], tab: string) {
  let cursor = 0
  function group(inLink: boolean): ComponentChildren[] {
    const result: ComponentChildren[] = []
    while (cursor < tokens.length) {
      const token = tokens[cursor++]
      const { tag, type, content, nesting } = token
      if (nesting === -1) break
      if (nesting === 1) {
        const children = group(inLink || type === 'link_open')
        if (type === 'link_open') {
          const value = target(token.attrGet('href') ?? '')
          result.push(value ? <Link tab={tab} value={value}>{children}</Link> : children)
        } else if (token.hidden || !tags.has(tag)) result.push(children)
        else {
          const element = h(tag, tag === 'ol' ? { start: token.attrGet('start') ?? 1 } : {}, children)
          result.push(tag === 'table' ? <div class="table" tabIndex={0}>{element}</div> : element)
        }
        continue
      }
      switch (type) {
        case 'inline': result.push(nodes(token.children ?? [], tab)); break
        case 'softbreak': result.push('\n'); break
        case 'hardbreak': result.push(<br/>); break
        case 'hr': result.push(<hr/>); break
        case 'code_inline': result.push(<code>{inLink ? content : <Text text={content} tab={tab}/>}</code>); break
        case 'fence': case 'code_block':
          result.push(<Code tab={tab} text={content} language={token.info.trim().split(/\s/)[0].slice(0, 40)}/>); break
        case 'text': result.push(inLink ? content : <Text tab={tab} text={content}/>); break
        default: result.push(content)
      }
    }
    return result
  }
  return group(false)
}

export function Markdown({ tab, text }: { tab: string; text: string }) {
  return <div class="markdown">{useMemo(() => nodes(md.parse(text, {}), tab), [tab, text])}</div>
}
