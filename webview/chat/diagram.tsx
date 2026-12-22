import { useEffect, useState } from 'preact/hooks'
import type { HostMessage } from '../../src/chat/protocol'
import { diagramRequest, diagramResult, maxDiagramLength, maxSvgLength, svgDataPrefix, type DiagramRequest, type DiagramResult } from '../diagram-protocol'
import { send } from './common'
import { Picture } from './image'

type Job = { request: DiagramRequest; finish: (image: string | null) => void }

const pending = new Map<number, Job>()
const renderTimeout = 5_000
let nextId = 0
let assetRequest: string | undefined
let frame: HTMLIFrameElement | undefined
let frameUrl: string | undefined
let ready = false
let active: Job | undefined
let timer: number | undefined

function failFrame() {
  window.clearTimeout(timer)
  window.removeEventListener('message', receive)
  frame?.remove()
  if (frameUrl) URL.revokeObjectURL(frameUrl)
  frameUrl = frame = assetRequest = undefined
  ready = false
  active = undefined
  for (const job of pending.values()) job.finish(null)
  pending.clear()
}

function receive(event: MessageEvent<DiagramResult | HostMessage>) {
  // The VS Code bridge shadows window.parent with this window. Its forwarding
  // frame shares our unique webview origin; reject opaque sandbox messages here.
  if (event.source && event.origin === window.origin && event.data?.type === 'diagram:asset') {
    const { request, data } = event.data
    if (!assetRequest || request !== assetRequest) return
    if (typeof data !== 'string' || data.length > 4_000_000 || !data.startsWith('<!doctype html>')) return failFrame()
    window.clearTimeout(timer)
    assetRequest = undefined
    if (!pending.size) return failFrame()
    launchFrame(data)
    return
  }
  if (event.origin !== 'null' || event.source !== frame?.contentWindow || !active) return
  const result = event.data
  if (result?.type !== diagramResult || result.id !== active.request.id) return
  const { image } = result
  if (image !== null && (typeof image !== 'string' || image.length > maxSvgLength * 9 || !image.startsWith(svgDataPrefix))) return
  window.clearTimeout(timer)
  const job = pending.get(result.id)
  pending.delete(result.id)
  active = undefined
  job?.finish(image)
  renderNext()
}

function renderNext() {
  if (!ready || active) return
  const job = pending.values().next().value
  if (!job) return
  active = job
  timer = window.setTimeout(failFrame, renderTimeout)
  // The sandbox intentionally has an opaque origin; replies must come from its WindowProxy.
  frame!.contentWindow!.postMessage(job.request, '*')
}

function launchFrame(html: string) {
  // VS Code serves local resources through the outer webview's service worker;
  // direct cross-origin iframe navigation does not go through that worker.
  const runner = document.createElement('iframe')
  runner.ariaHidden = 'true'
  runner.tabIndex = -1
  runner.width = '800'
  runner.height = '600'
  runner.style.position = 'fixed'
  runner.style.left = '-10000px'
  runner.referrerPolicy = 'no-referrer'
  runner.setAttribute('sandbox', 'allow-scripts')
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }))
  runner.src = `${url}#${encodeURIComponent(window.origin)}`
  runner.addEventListener('load', () => {
    if (frame !== runner) return
    window.clearTimeout(timer)
    URL.revokeObjectURL(url)
    frameUrl = undefined
    ready = true
    renderNext()
  }, { once: true })
  frame = runner
  frameUrl = url
  timer = window.setTimeout(failFrame, renderTimeout)
  document.body.append(runner)
}

function requestPreview(text: string, finish: Job['finish']) {
  if (text.length > maxDiagramLength || !text.trim()) {
    finish(null)
    return
  }
  const id = ++nextId
  const dark = document.body.classList.contains('vscode-dark') || document.body.classList.contains('vscode-high-contrast')
  pending.set(id, { request: { type: diagramRequest, id, text, dark }, finish })
  if (!frame && !assetRequest) {
    assetRequest = crypto.randomUUID()
    window.addEventListener('message', receive)
    timer = window.setTimeout(failFrame, renderTimeout)
    send({ type: 'diagram:load', request: assetRequest })
  }
  renderNext()
  return () => { pending.delete(id) }
}

export function Diagram({ tab, text, title, failed }: { tab: string; text: string; title: string; failed: string }) {
  const [result, setResult] = useState<{ text: string; image: string | null }>()
  useEffect(() => {
    let cancel: (() => void) | undefined
    // Streaming updates usually replace an incomplete fence before it can be rendered.
    const debounce = window.setTimeout(() => {
      cancel = requestPreview(text, image => setResult({ text, image }))
    }, 150)
    return () => {
      window.clearTimeout(debounce)
      cancel?.()
    }
  }, [text])

  if (result?.text !== text) return null
  return result.image
    ? <Picture tab={tab} label={title} src={result.image} onError={() => setResult({ text, image: null })}/>
    : <p class="diagram-status" role="status">{failed}</p>
}
