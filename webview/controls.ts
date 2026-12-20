import { SearchAddon } from '@xterm/addon-search'
import { WebLinksAddon } from '@xterm/addon-web-links'
import type { Terminal } from '@xterm/xterm'
import { fileLinks, passthrough } from '../src/terminalPanel/links'
import { cleanPaste, type ClientMessage, type Frame, type Preferences, type Strings } from '../src/terminalPanel/protocol'

const mac = /Mac/i.test(navigator.platform)

function droppedFiles(data: DataTransfer): string[] {
  const resources = data.getData('resources')
  if (resources) {
    try {
      const files: unknown = JSON.parse(resources)
      if (Array.isArray(files) && files.every(f => typeof f === 'string')) return files
    } catch { /* try URI list */ }
  }
  const uris = data.getData('text/uri-list').split(/\r?\n/).filter(s => /^(file|vscode-remote):/i.test(s))
  if (uris.length) return uris
  const paths = Array.from(data.files, file => (file as File & { path?: string }).path || '')
  if (paths.length) return paths.every(Boolean) ? paths : []
  return data.getData('text/plain').split(/\r?\n/).filter(Boolean)
}

// Map UTF-16 offsets back to cells (wide glyphs, combining marks, wrapped lines).
function links(term: Terminal, y: number, handler: { activate(e: MouseEvent, text: string): void, hover(): void, leave(): void }) {
  const buffer = term.buffer.active
  let first = y - 1
  while (first && buffer.getLine(first)?.isWrapped && y - first < 32) first--
  let text = ''
  const cells: { x: number, y: number }[] = []
  for (let row = first; row < first + 64; row++) {
    const line = buffer.getLine(row)
    if (!line || (row > first && !line.isWrapped)) break
    for (let col = 0; col < line.length; col++) {
      const cell = line.getCell(col)
      if (!cell?.getWidth()) continue
      const chars = cell.getChars() || ' '
      text += chars
      for (let i = 0; i < chars.length; i++) cells.push({ x: col + 1, y: row + 1 })
    }
  }
  return fileLinks(text).map(link => ({ text: link.value, ...handler,
    range: { start: cells[link.start], end: cells[link.end-1] } }))
}

export function controls(root: HTMLElement, term: Terminal, frame: Frame, s: Strings,
  config: () => Preferences, send: (message: ClientMessage) => void) {
  const { tab, epoch, readOnly } = frame
  const life = new AbortController()
  const capture = { signal: life.signal, capture: true }
  const channel = { tab, epoch }
  const link = (e: MouseEvent, data: string) => {
    e.preventDefault()
    if (mac ? e.metaKey : e.ctrlKey) send({ type: 'link', ...channel, data })
    else term.focus()
  }
  const handler = {
    activate: link,
    hover() { root.title = s.openLink.replace('{0}', mac ? 'Cmd' : 'Ctrl') },
    leave() { root.removeAttribute('title') }
  }
  term.options.linkHandler = handler
  term.loadAddon(new WebLinksAddon(link, handler))
  term.registerLinkProvider({ provideLinks: (y, callback) => callback(links(term, y, handler)) })
  const search = new SearchAddon()
  term.loadAddon(search)
  const box = document.createElement('div')
  box.className = 'find'
  box.role = 'search'
  box.ariaLabel = s.search
  const menu = document.createElement('div')
  menu.className = 'context'
  menu.role = 'menu'
  menu.ariaLabel = s.menu
  menu.hidden = box.hidden = true
  document.body.append(box, menu)
  function button(parent: HTMLElement, label: string, text: string, act: () => void) {
    const item = document.createElement('button')
    item.textContent = text
    item.title = item.ariaLabel = label
    item.onclick = act
    parent.append(item)
    return item
  }
  const input = document.createElement('input')
  input.placeholder = input.ariaLabel = s.search
  const status = document.createElement('span')
  status.role = 'status'
  box.append(input, status)
  function find(back = false, incremental = false) {
    const q = input.value
    if (!q) term.clearSelection()
    const found = !q || (back ? search.findPrevious(q) : search.findNext(q, { incremental }))
    status.textContent = found ? '' : s.notFound
  }
  const dismiss = () => {
    menu.hidden = box.hidden = true
    term.focus()
  }
  input.oninput = () => find(false, true)
  input.onkeydown = e => {
    if (e.key === 'Enter') { e.preventDefault(); find(e.shiftKey) }
  }
  button(box, s.previous, '↑', () => find(true))
  button(box, s.next, '↓', () => find())
  button(box, s.dismiss, '×', dismiss)
  const copy = () => {
    const data = term.getSelection()
    if (data) send({ type: 'copy', ...channel, data })
  }
  const paste = () => { if (!readOnly) send({ type: 'paste', ...channel }) }
  // Linux PRIMARY bypasses the host clipboard. Intercept it before xterm's paste handler.
  root.addEventListener('paste', e => {
    e.preventDefault()
    e.stopImmediatePropagation()
    if (!readOnly && e.clipboardData) term.paste(cleanPaste(e.clipboardData.getData('text/plain')))
  }, capture)
  const actions = { copy, paste, selectAll: () => term.selectAll(), clear: () => {
    term.clear()
    if (!readOnly) send({ type: 'clear', ...channel })
  } }
  const items = (Object.keys(actions) as (keyof typeof actions)[]).map(key => {
    const item = button(menu, s[key], s[key], () => { dismiss(); actions[key]() })
    item.role = 'menuitem'
    item.disabled = !!readOnly && key === 'paste'
    return item
  })
  menu.onkeydown = e => {
    const enabled = items.filter(item => !item.disabled)
    const index = enabled.indexOf(document.activeElement as HTMLButtonElement)
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      enabled[(index + (e.key === 'ArrowDown' ? 1 : -1) + enabled.length) % enabled.length].focus()
    }
  }
  root.addEventListener('contextmenu', e => {
    e.preventDefault()
    e.stopPropagation()
    menu.hidden = false
    menu.style.left = Math.max(0, Math.min(e.clientX, innerWidth - menu.offsetWidth)) + 'px'
    menu.style.top = Math.max(0, Math.min(e.clientY, innerHeight - menu.offsetHeight)) + 'px'
    items[0].focus()
  }, capture)
  window.addEventListener('pointerdown', e => {
    if (!menu.contains(e.target as Node)) menu.hidden = true
  }, capture)
  root.addEventListener('dragover', e => { e.preventDefault(); e.stopPropagation() }, capture)
  root.addEventListener('drop', e => {
    e.preventDefault()
    e.stopPropagation()
    if (e.dataTransfer && !readOnly) send({ type: 'drop', ...channel, paths: droppedFiles(e.dataTransfer) })
  }, capture)
  // Only passthrough chords should bubble to the workbench. Stop normal
  // terminal keys after xterm has processed them (including Ctrl+C).
  root.addEventListener('keydown', e => {
    if (!passthrough(e, config().keys, mac)) e.stopPropagation()
  }, { signal: life.signal })
  term.attachCustomKeyEventHandler(e => !passthrough(e, config().keys, mac))
  window.addEventListener('keydown', e => {
    const key = e.key.toLowerCase()
    const primary = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey
    const terminal = root.contains(e.target as Node)
    if (terminal && passthrough(e, config().keys, mac)) return
    if (key === 'escape' && (!menu.hidden || !box.hidden)) dismiss()
    else if (key === 'f6') {
      if (terminal) document.querySelector<HTMLElement>('[aria-selected=true]')?.focus()
      else term.focus()
    } else if (primary && !e.altKey && !e.shiftKey && key === 'f') {
      menu.hidden = true
      box.hidden = false
      input.focus()
      input.select()
    } else if (terminal && primary && !e.altKey && e.shiftKey === !mac && (key === 'c' || key === 'v')) {
      if (key === 'c') copy()
      else paste()
    } else return
    e.preventDefault()
    e.stopImmediatePropagation()
  }, capture)
  return () => {
    handler.leave()
    life.abort()
    menu.remove()
    box.remove()
  }
}
