import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import type { Attachment, FileAttachment, Tab } from '../../src/chat/protocol'
import { percent } from '../format'
import { providerNames } from '../../src/core/types'
import type { Item } from './reader'
import { Permission, Tray } from './tray'
import { format, Icon, send, t } from './common'
import { Mode, Model } from './header'
import { fileName, imageBytes, trigger, type Conversation } from './state'

type Suggestion = { name: string; description?: string; file?: FileAttachment }
type Props = { current: Tab; session: Conversation; enterToSend: boolean; editorContext: boolean; redraw: () => void }

async function readImage(file: File): Promise<Attachment> {
  const mimeType = file.type
  if ((mimeType !== 'image/jpeg' && mimeType !== 'image/png' && mimeType !== 'image/webp') || !file.size) throw Error('image')
  const reader = new FileReader()
  const data = await new Promise<string>((resolve, reject) => {
    reader.onload = () => resolve(String(reader.result).split(',')[1])
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
  return { type: 'image', mimeType, data }
}

export function Composer({ current, session, enterToSend, editorContext, redraw }: Props) {
  const { id: tab, header, status, queued } = current
  const { text, attachments, editor, reading, error } = session
  const pending = !!session.pending
  const { context } = header
  const input = useRef<HTMLTextAreaElement>(null)
  const [picker, setPicker] = useState<ReturnType<typeof trigger>>()
  const [row, setRow] = useState(0)
  const [, update] = useState(0)
  const refresh = () => update(n => n + 1)
  const requests = session.items.filter((i): i is Item<'permission'> => i.kind === 'permission' && i.resolved === undefined)
  const request = requests.at(0)
  useLayoutEffect(() => { if (request) setPicker(undefined) }, [request?.id])
  const query = picker?.query ?? ''
  const files = picker?.kind === '@'
  const commands = (header.commands ?? []).filter(c => c.name.toLowerCase().startsWith(query.toLowerCase()))
  const results: Suggestion[] = files ? (session.files?.query === query ? session.files.files : [])
    .map(file => ({ file, name: file.path })) : commands.map(c => ({ ...c, name: '/' + c.name }))
  const exact = commands.findIndex(c => '/' + c.name === text)
  if (!files && exact > 0) results.unshift(...results.splice(exact, 1))
  const active = Math.min(row, results.length - 1)
  useEffect(() => {
    if (!files) return
    const timer = setTimeout(() => {
      session.files = { query, files: [] }
      send({ type: 'files', tab, query })
    }, 100)
    return () => clearTimeout(timer)
  }, [tab, files, query])
  useLayoutEffect(() => {
    const panel = document.getElementById('suggestions')
    if (!panel) return
    const position = () => {
      panel.style.bottom = innerHeight - panel.parentElement!.getBoundingClientRect().top + 4 + 'px'
    }
    position()
    document.getElementById('option-' + active)?.scrollIntoView({ block: 'nearest' })
    const observer = new ResizeObserver(position)
    observer.observe(panel.parentElement!)
    return () => observer.disconnect()
  }, [picker, active])
  useLayoutEffect(() => {
    const node = input.current!
    const resize = () => {
      node.style.height = 'auto'
      node.style.height = (node.scrollHeight + 2) + 'px'
    }
    resize()
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [text])
  useLayoutEffect(() => {
    if (session.focus && !request) {
      session.focus = false
      input.current?.focus()
      input.current?.setSelectionRange(session.text.length, session.text.length)
      setPicker(undefined)
    }
  })

  function change(value: string, cursor: number, suggest = true) {
    if (value.length > 100000) { session.error = 'tooLong'; refresh(); return }
    if (!value) session.remind = false
    session.text = value
    session.error = ''
    const match = !request && suggest && trigger(value, cursor)
    setPicker(match && (match.kind === '@' || header.commands?.length) ? match : undefined)
    setRow(0)
    refresh()
  }
  function attach(file: FileAttachment) {
    if (attachments.some(a => a.type === 'file' && fileName(a) === fileName(file))) return true
    if (attachments.length >= 16) { session.error = 'limit'; refresh(); return false }
    session.attachments = [...attachments, file]
    session.error = ''
    refresh()
    return true
  }
  function choose(item: Suggestion) {
    if (!picker || pending || reading || (item.file && !attach(item.file))) return
    const prefix = text.slice(0, picker.start) + (item.file ? '' : item.name + ' ')
    change(prefix + text.slice(picker.end), prefix.length, false)
    const node = input.current!
    node.focus()
    node.value = session.text
    node.setSelectionRange(prefix.length, prefix.length)
  }
  function insertTrigger(mark: string) {
    const node = input.current!
    node.focus()
    const prefix = text.slice(0, node.selectionStart)
    const start = prefix + (prefix && !/\s$/.test(prefix) ? ' ' : '') + mark
    change(start + text.slice(node.selectionEnd), start.length)
    node.value = session.text
    node.setSelectionRange(start.length, start.length)
  }
  async function paste(images: File[]) {
    if (!header.image) session.error = 'unsupported'
    else if (images.length + attachments.length > 16) session.error = 'limit'
    else if (images.reduce((size, f) => size + f.size, imageBytes(attachments)) > 5 * 1024 * 1024) session.error = 'invalidImage'
    else {
      session.reading = true
      refresh()
      try {
        session.attachments = [...attachments, ...await Promise.all(images.map(readImage))]
        session.error = ''
      } catch { session.error = 'invalidImage' }
      finally { session.reading = false }
    }
    redraw()
  }
  const running = ['running', 'permission', 'stopping'].includes(status)
  const canQueue = status === 'running' && !queued
  const ready = !pending && !reading && (!!text.trim() || !!attachments.length)
  function submit() {
    if (!ready || (status !== 'idle' && !canQueue)) return
    session.pending = { length: text.length }
    setPicker(undefined)
    refresh()
    send({ type: canQueue ? 'enqueue' : 'prompt', tab, text, ...(attachments.length ? { attachments } : {}) })
  }

  return <footer>
    <Tray {...{ session, current, redraw }} compact={!!request}/>
    <Permission item={request} current={current} waiting={requests.length - 1}/>
    <div class="composer">
      {picker && !request && <div class="picker" role="listbox" id="suggestions" aria-label={files ? t.attach : t.slash}>
        {!results.length && <small>{files && session.files?.query !== query ? t.loading : t.noResults}</small>}
        {results.map((item, i) => <button key={item.name} id={'option-' + i} tabIndex={-1}
          role="option" aria-selected={i === active} onMouseDown={e => e.preventDefault()} onClick={() => choose(item)}>
          <Icon name={files ? 'file' : 'symbol-method'}/>{item.name}<small>{item.description}</small></button>)}
      </div>}
      <div class="chips">
        {attachments.map((a, i) => {
          const label = a.type === 'file' ? fileName(a) : t.image + ' ' + (i + 1) + ' · ' + a.mimeType.slice(6)
          return <button class="chip" title={label} aria-label={t.remove + ' · ' + label} disabled={pending || reading}
            onClick={() => { session.attachments = attachments.filter((_, n) => n !== i); session.error = ''; refresh() }}>
            <Icon name={a.type === 'file' ? 'file' : 'file-media'}/><span>{label}</span><Icon name="close"/>
          </button>
        })}
        {editorContext && editor && !attachments.some(a => a.type === 'file' && fileName(a) === fileName(editor)) &&
          <button class="chip editor" title={t.attach + ' · ' + fileName(editor)} disabled={pending || reading}
            onClick={() => { attach(editor); input.current?.focus() }}>
            <Icon name="add"/><span>{fileName(editor)}</span></button>}
      </div>
      {session.remind && <small>{t.remind}</small>}
      {error && <small class="failed" role="alert">{t[error]}</small>}
      <textarea ref={input} rows={2} maxLength={100000} value={text} readOnly={pending} aria-label={t.input}
        title={[enterToSend ? t.enter : t.ctrlEnter, header.image && t.paste].filter(Boolean).join(' · ')}
        aria-autocomplete="list" aria-controls={picker ? 'suggestions' : undefined}
        aria-activedescendant={picker && active >= 0 ? 'option-' + active : undefined}
        placeholder={format(header.commands?.length ? t.ask : t.askFiles, providerNames[header.provider])} onInput={e => change(e.currentTarget.value, e.currentTarget.selectionStart)}
        onClick={() => setPicker(undefined)} onBlur={() => setPicker(undefined)}
        onPaste={e => {
          const images = Array.from(e.clipboardData?.files ?? []).filter(f => f.type.startsWith('image/'))
          if (!images.length) return
          e.preventDefault()
          if (!reading && !pending) void paste(images)
        }}
        onKeyDown={e => {
          if (e.isComposing) return
          if (picker) {
            if (e.key === 'Escape') { e.preventDefault(); setPicker(undefined); return }
            if (results.length && ['ArrowDown','ArrowUp'].includes(e.key)) {
              e.preventDefault()
              setRow((active + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length)
              return
            }
            if (files && e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && active < 0) {
              e.preventDefault()
              return
            }
            if (!e.ctrlKey && !e.metaKey && !e.shiftKey && (e.key === 'Enter' || e.key === 'Tab') && active >= 0 &&
                !(e.key === 'Enter' && !files && results[active].name === text)) {
              e.preventDefault()
              choose(results[active])
              return
            }
            if (['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) setPicker(undefined)
          }
          if (e.key === 'Enter' && !e.shiftKey && (enterToSend || e.ctrlKey || e.metaKey)) {
            e.preventDefault()
            if (!e.repeat) submit()
          }
        }}/>
      <div class="toolbar">
        <button class="attach" title={t.attach} aria-label={t.attach} disabled={pending || reading || !!request}
          onClick={() => insertTrigger('@')}><Icon name="mention"/></button>
        {!!header.commands?.length && <button title={t.slash} aria-label={t.slash} disabled={pending || !!text || !!request}
          onClick={() => insertTrigger('/')}>/</button>}
        <div class="choices"><Model current={current}/><Mode current={current}/></div>
        <span class="folder" title={t.folder} aria-label={t.folder}><Icon name="folder"/>./</span>
        {context && <small class="context" title={context.size > 0 ? format(t.tokens, context.used, context.size) : t.context}>
          <span>{t.context} </span>{context.size > 0 ? percent(context.used * 100 / context.size) : context.used + ' token'}
        </small>}
        <div class="actions">
          {canQueue && ready && <button class="enqueue" onClick={submit}>{t.enqueue}</button>}
          {running ? <button class="primary stop" title={t.stop} aria-label={t.stop}
            disabled={status === 'stopping'} onClick={() => send({ type: 'cancel', tab })}>
            <Icon name="debug-stop"/></button> :
            <button class="primary send" title={t.send} aria-label={t.send} disabled={!ready || status !== 'idle'}
              onClick={submit}><Icon name="send"/></button>}
        </div>
      </div>
    </div>
    <aside title={t.safetyDetail} aria-label={t.safetyDetail}><Icon name="info"/><span>{t.safety}</span></aside>
  </footer>
}
