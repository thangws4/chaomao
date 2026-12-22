import { diagramRequest, diagramResult, maxDiagramLength, maxSvgLength, svgDataPrefix, type DiagramRequest, type DiagramResult } from './diagram-protocol'
import { withinGanttBudget, type GanttDatabase } from './gantt'

// The pinned, prebundled tiny distribution is loaded by the generated document.
const mermaid = (globalThis as typeof globalThis & {
  mermaid: {
    mermaidAPI: { getDiagramFromText(text: string): Promise<{ type: string; db: GanttDatabase }> }
    initialize(config: { startOnLoad: false; securityLevel: 'strict'; suppressErrorRendering: true; htmlLabels: false; layout: 'dagre'; maxTextSize: number; maxEdges: number; theme: 'dark' | 'default'; gantt: typeof ganttLayout }): void
    render(id: string, text: string, container: HTMLElement): Promise<{ svg: string }>
  }
}).mermaid
// Size the bars and text for a sidebar rather than Mermaid's desktop defaults.
const ganttLayout = { useWidth: 580, leftPadding: 100, rightPadding: 40, barHeight: 28, fontSize: 16, sectionFontSize: 15 }
const parentOrigin = decodeURIComponent(location.hash.slice(1))
const nonce = (document.currentScript as HTMLScriptElement).nonce!
// A blob document inherits the webview policy. Mermaid makes its own style
// elements/attributes, so authorize its elements and use CSSOM for declarations
// without allowing arbitrary inline styles in either document.
for (const method of ['createElement', 'createElementNS'] as const) {
  Object.defineProperty(document, method, { value: new Proxy(document[method], {
    apply(target, doc, args) {
      const element: Element = Reflect.apply(target, doc, args)
      if (element.localName === 'style') element.setAttribute('nonce', nonce)
      return element
    }
  }) })
}
const setAttribute = Element.prototype.setAttribute
Element.prototype.setAttribute = function (name, value) {
  if (name === 'style' && (this instanceof SVGElement || this instanceof HTMLElement)) this.style.cssText = value
  else setAttribute.call(this, name, value)
}

// DOMPurify reparses Mermaid's serialized SVG. Stage inline declarations as
// data attributes during that parse, keeping style attributes blocked by CSP.
// The allowlist below still validates the parsed SVG and each CSS declaration.
const parse = DOMParser.prototype.parseFromString
const stagedStyle = 'data-diagram-style'
DOMParser.prototype.parseFromString = function (markup, type) {
  const serialized = String(markup) // DOMPurify may pass TrustedHTML.
  if (/^(?:<remove><\/remove>)?<svg id="diagram-\d+"/.test(serialized)) {
    markup = serialized.replace(/<[a-z][\w:.-]*(?=[\s/>])(?:[^"'<>]|"[^"]*"|'[^']*')*>/gi, tag =>
      tag.replace(/("[^"]*"|'[^']*')|(\s)style(?==)/gi, (_, quoted?: string, space?: string) => quoted ?? `${space}${stagedStyle}`))
  }
  return parse.call(this, markup, type)
}

const container = document.createElement('div')
document.body.append(container)

const svgNamespace = 'http://www.w3.org/2000/svg'
const elements = new Set('svg g defs marker path line polyline polygon rect circle ellipse text tspan title desc style use clipPath linearGradient radialGradient stop'.split(' '))
const attributes = new Set('id class role aria-label aria-labelledby aria-describedby aria-roledescription viewBox preserveAspectRatio width height x y x1 x2 y1 y2 dx dy d points cx cy r rx ry fx fy offset transform gradientTransform gradientUnits clipPathUnits markerUnits markerWidth markerHeight refX refY orient textLength lengthAdjust'.split(' '))
const presentation = new Set('fill fill-opacity fill-rule stroke stroke-width stroke-opacity stroke-linecap stroke-linejoin stroke-miterlimit stroke-dasharray stroke-dashoffset opacity color font-family font-size font-style font-weight letter-spacing text-align text-anchor dominant-baseline alignment-baseline white-space paint-order visibility display vector-effect clip-path clip-rule marker-start marker-mid marker-end stop-color stop-opacity'.split(' '))
const fragment = /^#[\w.:-]+$/
const localUrl = /^url\(\s*(['"]?)(#[\w.:-]+)\1\s*\)$/i

function safeValue(value: string) {
  return !value.includes('\\') && (!/url\s*\(/i.test(value) || localUrl.test(value))
}

function safeDeclarations(style: CSSStyleDeclaration) {
  let result = ''
  for (let i = 0; i < style.length; i++) {
    const name = style.item(i)
    if (!presentation.has(name)) continue
    const value = style.getPropertyValue(name)
    if (safeValue(value)) result += `${name}:${value}${style.getPropertyPriority(name) ? '!important' : ''};`
  }
  return result
}

function sanitizeSvg(svg: string, gantt: boolean) {
  if (svg.length > maxSvgLength) return null
  const parsed = new DOMParser().parseFromString(svg, 'image/svg+xml')
  const root = parsed.documentElement
  if (parsed.doctype || root.namespaceURI !== svgNamespace || root.localName !== 'svg' || root.querySelector('parsererror')) return null
  const bounds = root.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number)
  if (!bounds || bounds.length !== 4 || bounds.some(bound => !Number.isFinite(bound) || Math.abs(bound) > 1_000_000)) return null
  const [, , width, height] = bounds
  if (width <= 0 || height <= 0) return null
  const scale = Math.min(1, 4096 / width, 4096 / height)
  root.setAttribute('width', String(Math.max(1, Math.round(width * scale))))
  root.setAttribute('height', String(Math.max(1, Math.round(height * scale))))

  const inlineStyle = document.createElement('span').style
  for (const node of [root, ...root.querySelectorAll('*')]) {
    const name = node.localName
    if (node.namespaceURI !== svgNamespace || !elements.has(name)) {
      // Preserve labels and shapes inside links, but leave no link behind.
      if (node.namespaceURI === svgNamespace && name === 'a') node.replaceWith(...node.childNodes)
      else node.remove()
      continue
    }
    if (name === 'style') {
      const sheet = new CSSStyleSheet()
      sheet.replaceSync(node.textContent ?? '')
      let css = ''
      for (const rule of sheet.cssRules) {
        if (!(rule instanceof CSSStyleRule)) continue
        const declarations = safeDeclarations(rule.style)
        if (declarations) css += `${rule.selectorText}{${declarations}}`
      }
      node.textContent = css
    }
    const origin = gantt && name === 'rect' && node.matches('.task.milestone') && node.getAttribute('transform-origin')
    for (const attr of Array.from(node.attributes)) {
      if (attr.namespaceURI === 'http://www.w3.org/2000/xmlns/') continue
      if (attr.localName === 'href' && name === 'use' && fragment.test(attr.value)) continue
      if (!attr.namespaceURI) {
        if (attributes.has(attr.name) || (presentation.has(attr.name) && safeValue(attr.value))) continue
        if (attr.name === stagedStyle && node instanceof SVGElement) {
          inlineStyle.cssText = attr.value
          node.style.cssText = safeDeclarations(inlineStyle)
        }
      }
      node.removeAttributeNode(attr)
    }
    // Preserve only Mermaid 12.4.1's milestone transform. The general CSS
    // filter intentionally drops transforms and transform origins.
    if (origin && /^-?\d{1,4}(?:\.\d+)?px -?\d{1,4}(?:\.\d+)?px$/.test(origin) && node instanceof SVGElement) {
      node.style.transformOrigin = origin
      node.style.transform = 'rotate(45deg) scale(0.8,0.8)'
    }
  }
  const sanitized = new XMLSerializer().serializeToString(root)
  return sanitized.length <= maxSvgLength ? svgDataPrefix + encodeURIComponent(sanitized) : null
}

function limitedSource(text: string) {
  if (text.length > maxDiagramLength || text.includes('%%{') || text.includes('\0')) return null
  const source = text.trim().replace(/^(?:[\t ]*%%[^\n]*\n[\t \r\n]*)+/, '')
  // Preview only the supported grammars; do not allow front matter/config to precede them.
  if (!/^(?:graph|flowchart|sequenceDiagram|xychart(?:-beta)?|gantt)(?=\s|;|$)/.test(source)) return null
  let budget = 300
  for (const char of source) if ((char === '\n' || char === ';' || char === '&' || char === ',') && --budget < 0) return null
  return source
}

let rendering = false
window.addEventListener('message', async (event: MessageEvent<DiagramRequest>) => {
  if (rendering || event.source !== window.parent || event.origin !== parentOrigin || event.origin === 'null') return
  const request = event.data
  if (request?.type !== diagramRequest || !Number.isSafeInteger(request.id) || request.id < 1 || typeof request.text !== 'string' || typeof request.dark !== 'boolean') return
  rendering = true
  let image: string | null = null
  try {
    const source = limitedSource(request.text)
    if (source) {
      mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', suppressErrorRendering: true, htmlLabels: false,
        layout: 'dagre', maxTextSize: maxDiagramLength, maxEdges: 150, theme: request.dark ? 'dark' : 'default', gantt: ganttLayout })
      const gantt = source.startsWith('gantt')
      if (gantt) {
        const { type, db } = await mermaid.mermaidAPI.getDiagramFromText(source)
        if (type !== 'gantt' || !withinGanttBudget(db)) throw new Error('Unsupported Gantt range')
      }
      const { svg } = await mermaid.render(`diagram-${request.id}`, source, container)
      image = sanitizeSvg(svg, gantt)
    }
  } catch {
    // The parent displays its localized fallback without echoing parser errors.
  } finally {
    container.replaceChildren()
    rendering = false
  }
  const result: DiagramResult = { type: diagramResult, id: request.id, image }
  window.parent.postMessage(result, parentOrigin)
})
