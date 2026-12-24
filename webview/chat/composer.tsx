import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { queueLimit, type Attachment, type FileAttachment, type Tab } from '../../src/chat/protocol'
import { percent } from '../format'
import { providerNames } from '../../src/core/types'
import { openRequests } from './reader'
import { Request, Tray } from './tray'
import { format, Icon, send, t } from './common'
import { Glyph } from './glyph'
import { Picture } from './image'
import { Choices, Help, Picker, type Setting } from './picker'
import { commandList, route, type LocalCommand } from '../../src/chat/commands'
import { canMention, mentionName } from '../../src/chat/mentions'
import { fileName, imageBytes, trigger, type Conversation } from './state'

type Suggestion = { name: string; description?: string; action?: LocalCommand; file?: FileAttachment }
type Props = { current: Tab; session: Conversation; enterToSend: boolean; sync: () => void; history: () => void; redraw: () => void }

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

export function Composer({ current, session, enterToSend, sync, history, redraw }: Props) {
  const { id: tab, header, status, queue = [] } = current
  const { text, attachments, reading, error } = session
  const pending = !!session.pending
  // The CLI takes a new model, effort or mode also while it answers.
  const configurable = status === 'idle' || status === 'running'
  const settingsDisabled = pending || reading || !configurable
  const { context } = header
  const input = useRef<HTMLTextAreaElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const [picker, setPicker] = useState<ReturnType<typeof trigger> | { kind: '/'; query: ''; start: 0; end: 0; browse: true }>()
  const browse = picker && 'browse' in picker
  const [setting, setSetting] = useState<Setting>()
  const [help, setHelp] = useState(false)
  const [row, setRow] = useState(0)
  const [, update] = useState(0)
  const refresh = () => { sync(); update(n => n + 1) }
  const request = openRequests(session.items).at(0)
  useLayoutEffect(() => {
    if (request || !configurable) {
      // Effort changes start a configuration request without leaving the Model picker.
      setSetting(active => !request && status === 'starting' && !current.switching && active === 'model' ? active : undefined)
    }
    if (request) { setPicker(undefined); setHelp(false) }
  }, [request?.id, status, current.switching])
  const query = picker?.query ?? ''
  const files = picker?.kind === '@'
  const results: Suggestion[] = files ? (session.files?.query === query ? session.files.files : [])
    .map(file => ({ file, name: file.path })) : picker ? commandList(t, header.commands, query) : []
  const exact = results.findIndex(c => c.name === text)
  const active = Math.min(row < 0 ? Math.max(0, exact) : row, results.length - 1)
  useEffect(() => {
    if (!files) return
    const timer = setTimeout(() => {
      session.files = { query, files: [] }
      send({ type: 'files', tab, query })
    }, 100)
    return () => clearTimeout(timer)
  }, [tab, files, query])
  useLayoutEffect(() => {
    if (session.focus && !request) {
      setSetting(undefined)
      session.focus = false
      input.current?.focus()
      input.current?.setSelectionRange(session.text.length, session.text.length)
      setPicker(undefined)
    }
  })

  function change(value: string, cursor: number, suggest = true) {
    if (value.length > 100000) { session.error = 'tooLong'; refresh(); return }
    if (!value) session.remind = false
    session.write(value)
    session.error = ''
    const match = !request && suggest && trigger(value, cursor)
    setPicker(match || undefined)
    setRow(-1)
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
  function local(action: LocalCommand) {
    setPicker(undefined)
    input.current?.focus()
    if (action === 'sessions' ? status !== 'idle' : (action === 'model' || action === 'mode') && !configurable) {
      session.error = 'busyCommand'
      refresh()
      return
    }
    if (!browse) change('', 0, false)
    switch (action) {
      case 'help': return setHelp(true)
      case 'model': case 'mode': return setSetting(action)
      case 'sessions': return history()
      case 'new': return send({ type: 'newSession', tab })
      case 'agent': session.panel = 'accounts'; return redraw()
      case 'plugins': session.panel = 'plugins'; return redraw()
    }
  }
  function choose(item: Suggestion, complete = false) {
    if (!picker || pending || reading || (item.file && !attach(item.file))) return
    if (item.action && (!complete || browse)) return local(item.action)
    const prefix = text.slice(0, picker.start) + (item.file ? '@' + mentionName(item.file) : item.name) + ' '
    change(prefix + text.slice(picker.end).replace(/^ /, ''), prefix.length, false)
    const node = input.current!
    node.focus()
    node.value = session.text
    node.setSelectionRange(prefix.length, prefix.length)
  }
  function slash() {
    input.current?.focus()
    if (!text) return change('/', 1)
    // Browsing commands never replaces the selected part of a draft.
    setPicker({ kind: '/', query: '', start: 0, end: 0, browse: true })
    setRow(0)
  }
  function insert(token: string) {
    const node = input.current!
    node.focus()
    const prefix = text.slice(0, node.selectionStart)
    const start = prefix + (prefix && !/\s$/.test(prefix) ? ' ' : '') + token
    change(start + text.slice(node.selectionEnd), start.length)
    node.value = session.text
    node.setSelectionRange(start.length, start.length)
  }
  /** The text comes back when the user closes the editor tab. */
  function write(dictate: boolean) {
    send({ type: 'write', tab, text, dictate })
    change('', 0, false)
  }
  async function paste(images: File[]) {
    if (!header.image) session.error = 'unsupported'
    else if (images.length + attachments.length > 16) session.error = 'limit'
    else if (images.reduce((size, f) => size + f.size, imageBytes(attachments)) > 5 * 1024 * 1024) session.error = 'invalidImage'
    else {
      session.reading = true
      refresh()
      try {
        const added = await Promise.all(images.map(readImage))
        // An unsent message can come back while the images are read.
        session.attachments = [...session.attachments, ...added]
        session.error = ''
      } catch { session.error = 'invalidImage' }
      finally { session.reading = false }
    }
    redraw()
  }
  const running = ['running', 'permission', 'stopping'].includes(status)
  const canQueue = status === 'running' && queue.length < queueLimit && !session.handoff
  // A command needs a turn of its own.
  const canSteer = status === 'running' && !!header.steer && !session.handoff && !text.trimStart().startsWith('/')
  const ready = !pending && !reading && (!!text.trim() || !!attachments.length)
  const suggestion = !text && !pending && !request && status === 'idle' ? header.suggestion : undefined
  function accept(value: string) {
    change(value, value.length, false)
    const node = input.current!
    node.focus()
    node.value = value
    node.setSelectionRange(value.length, value.length)
  }
  const marks = session.mentions
  const inline = new Set(marks.map(m => m.name))
  // With mentions, the frame scrolls instead of the text box. A long draft keeps its place when that changes.
  const entry = useRef<HTMLDivElement>(null)
  const scrolled = useRef(0)
  const scroller = () => (marks.length ? entry : input).current!
  useLayoutEffect(() => { scroller().scrollTop = scrolled.current }, [!marks.length])
  const { open } = session
  const included = open && session.hidden !== open.path
  const known = attachments.some(a => a.type === 'file' && a.path === open?.path)
  /** What goes with the message. A command takes no context. */
  function outgoing() {
    return included && !known && attachments.length < 16 && !text.trimStart().startsWith('/') ? [...attachments, open] : attachments
  }
  function submit(now = false) {
    if (!ready || request) return
    const command = route(text, header.commands)
    if (command === 'unknown') {
      setPicker(undefined)
      session.error = 'unknownCommand'
      input.current?.focus()
      refresh()
      return
    }
    if (command !== 'prompt') return local(command)
    if (status !== 'idle' && !(now ? canSteer : canQueue)) return
    // A message that came back can exceed the limits together with the draft.
    if (attachments.length > 16 || imageBytes(attachments) > 5 * 1024 * 1024) {
      session.error = attachments.length > 16 ? 'limit' : 'invalidImage'
      refresh()
      return
    }
    session.pending = { length: text.length, attachments: attachments.length }
    setPicker(undefined)
    refresh()
    const files = outgoing()
    send({ type: status === 'idle' ? 'prompt' : now ? 'interject' : 'enqueue', tab, text, ...(session.handoff ? { handoff: session.handoff } : {}), ...(files.length ? { attachments: files } : {}) })
  }

  return <footer>
    {session.handoff && <button class="transfer" disabled={pending} onClick={() => { session.truncated = false; session.preview = session.handoff; session.panel = 'handoff'; redraw() }}>
      <Icon name="note"/>{t.nextContext} · {header.account}<Icon name="edit"/></button>}
    <Tray {...{ session, current, redraw }} compact={!!request}/>
    <Request session={session} current={current}/>
    {context && <small class="context" title={context.size > 0 ? format(t.tokens, context.used, context.size) : t.context}>
      {t.context} · {context.size > 0 ? percent(context.used * 100 / context.size) : context.used + ' token'}
    </small>}
    <div class="composer">
      {help && !request && <Help {...{ current, enterToSend }} close={() => setHelp(false)}/>}
      {picker && !request && <Picker active={active}>
        <div role="listbox" id="suggestions" aria-label={files ? t.mention : t.slash}>
          {!results.length && <small>{files ? session.files?.query !== query ? t.loading : t.noResults : t.unknownCommand}</small>}
          {results.map((item, i) => <>
            {!files && (!i || !!item.action !== !!results[i - 1].action) &&
              <div class="source" role="presentation">{item.action ? t.localCommands : t.sessionCommands}</div>}
            <button key={item.name} id={'option-' + i} tabIndex={-1} class={i === active ? 'highlight' : ''}
              role="option" aria-selected={i === active}
              aria-label={files ? item.name : [item.name, item.description, item.action ? t.localCommands : t.sessionCommands].join(' · ')} onClick={() => choose(item)}>
              {files && <Icon name="file"/>}<span>{item.name}</span>{item.description && <small>{item.description}</small>}
            </button>
          </>)}
        </div>
      </Picker>}
      <div class="chips">
        {open && !known && <button class={'chip open-file' + (included ? '' : ' off')} aria-pressed={included} title={included ? t.openFile : t.openFileOff} disabled={pending}
          onClick={() => { session.hidden = included ? open.path : undefined; refresh() }}>
          <Icon name={included ? 'eye' : 'eye-closed'}/><span>{fileName({ ...open, path: open.path.split('/').at(-1)! })}</span></button>}
        {attachments.map((a, i) => {
          if (canMention(a) && inline.has(mentionName(a))) return
          const label = a.type === 'file' ? fileName(a) : t.image + ' ' + (i + 1) + ' · ' + a.mimeType.slice(6)
          const remove = { 'aria-label': t.remove + ' · ' + label, disabled: pending || reading,
            onClick: () => { session.attachments = attachments.filter((_, n) => n !== i); session.error = ''; refresh() } }
          if (a.type === 'file') return <button class="chip" title={label} {...remove}>
            <Icon name="file"/><span>{label}</span><Icon name="close"/></button>
          return <span class="chip">
            <Picture tab={current.id} src={'data:' + a.mimeType + ';base64,' + a.data} label={label}><Icon name="file-media"/><span>{label}</span></Picture>
            <button title={t.remove} {...remove}><Icon name="close"/></button></span>
        })}
      </div>
      {session.remind && <small>{t.remind}</small>}
      {error && <small class="failed" role="alert">{t[error]}</small>}
      <div ref={entry} class={'entry' + (marks.length ? ' marked' : '')} onScrollCapture={() => { scrolled.current = scroller().scrollTop }}>
      {!!marks.length && <div class="marks" aria-hidden="true">{marks.map(({ start, end }, i) => <>
        {text.slice(marks[i - 1]?.end ?? 0, start)}<mark>{text.slice(start, end)}</mark></>)}{text.slice(marks.at(-1)!.end)}</div>}
      <textarea ref={input} rows={1} maxLength={100000} value={text} readOnly={pending} aria-label={t.input}
        title={[enterToSend ? t.enter : t.ctrlEnter, header.image && t.paste].filter(Boolean).join(' · ')}
        aria-autocomplete="list" aria-controls={picker ? 'suggestions' : undefined}
        aria-activedescendant={picker && active >= 0 ? 'option-' + active : undefined}
        placeholder={suggestion ?? format(t.ask, providerNames[header.provider])} onInput={e => change(e.currentTarget.value, e.currentTarget.selectionStart)}
        onClick={() => setPicker(undefined)} onBlur={() => setPicker(undefined)}
        onPaste={e => {
          const images = Array.from(e.clipboardData?.files ?? []).filter(f => f.type.startsWith('image/'))
          if (!images.length) return
          e.preventDefault()
          if (!reading && !pending) void paste(images)
        }}
        onKeyDown={e => {
          if (e.isComposing || e.keyCode === 229) return
          if (e.key === 'Tab' && e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey &&
              !picker && !pending && !reading && !request && configurable && (header.modes?.length ?? 0) > 1) {
            e.preventDefault()
            if (!e.repeat) setSetting('mode')
            return
          }
          if (suggestion && e.key === 'Tab' && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) {
            e.preventDefault()
            accept(suggestion)
            return
          }
          if (picker) {
            if (e.key === 'Escape' && !e.ctrlKey && !e.metaKey) { e.preventDefault(); setPicker(undefined); return }
            if (results.length && ['ArrowDown','ArrowUp'].includes(e.key)) {
              e.preventDefault()
              setRow((active + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length)
              return
            }
            if (browse && e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              if (!e.repeat && active >= 0) choose(results[active])
              return
            }
            if (files && e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && active < 0) {
              e.preventDefault()
              return
            }
            if (!e.ctrlKey && !e.metaKey && !e.shiftKey && (e.key === 'Enter' || e.key === 'Tab') && active >= 0 &&
                !(e.key === 'Enter' && !files && results[active].name === text)) {
              e.preventDefault()
              if (!e.repeat) choose(results[active], e.key === 'Tab')
              return
            }
            if (['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) setPicker(undefined)
          }
          if (e.key === 'Enter' && e.altKey && !e.shiftKey && canSteer) {
            e.preventDefault()
            if (!e.repeat) submit(true)
            return
          }
          if (e.key === 'Enter' && !e.shiftKey && (enterToSend || e.ctrlKey || e.metaKey)) {
            e.preventDefault()
            if (!e.repeat) submit()
          }
        }}/>
      </div>
      {suggestion && <button class="suggestion" title={t.acceptSuggestion} aria-label={t.acceptSuggestion + ' · ' + suggestion}
        onClick={() => accept(suggestion)}><kbd>Tab</kbd></button>}
      <div class="toolbar">
        <button class="attach" popovertarget="add-menu" title={t.add} aria-label={t.add} disabled={pending || reading || !!request}><Glyph name="plus"/></button>
        <div class="back-menu" id="add-menu" ref={menu} popover="auto" onClick={() => menu.current?.hidePopover()}>
          <button title={t.attachHelp} onClick={() => send({ type: 'attach', tab })}><Glyph name="upload"/>{t.attach}</button>
          <button title={t.mentionHelp} onClick={() => insert('@')}><Glyph name="file"/>{t.mention}</button>
          <button title={t.writeHelp} onClick={() => write(false)}><Glyph name="pencil"/>{t.writeInEditor}</button>
          <button title={t.dictateHelp} onClick={() => write(true)}><Glyph name="mic"/>{t.dictate}</button>
          {header.provider === 'claude' && <button title={status === 'idle' ? t.browseHelp : t.busyCommand} disabled={status !== 'idle'}
            onClick={() => { send({ type: 'browse', tab }); insert('@browser ') }}><Glyph name="globe"/>{t.browse}</button>}
        </div>
        <button class="slash" title={t.slash} aria-label={t.slash} disabled={pending || reading || !!request}
          onClick={slash}>/</button>
        <Choices current={current} setting={setting} disabled={settingsDisabled}
          open={name => { setPicker(undefined); setSetting(name) }}
          close={restore => {
            // The old picker can lose focus while its replacement is mounting.
            setSetting(active => active === setting ? undefined : active)
            if (restore && !request) input.current?.focus()
          }}/>
        <div class="actions">
          {canQueue && ready && <button class="enqueue" title={t.enqueue} aria-label={t.enqueue} onClick={() => submit()}><Glyph name="clock"/></button>}
          {canSteer && ready && <button class="enqueue send-now" title={t.sendNow + ' (Alt+Enter)'} aria-label={t.sendNow} onClick={() => submit(true)}><Icon name="arrow-up"/></button>}
          {running ? <button class="primary stop" title={t.stop} aria-label={t.stop}
            disabled={status === 'stopping'} onClick={() => send({ type: 'cancel', tab })}>
            <Icon name="debug-stop"/></button> :
            <button class="primary send" title={t.send} aria-label={t.send} disabled={!ready || status !== 'idle'}
              onClick={() => submit()}><Icon name="newline"/></button>}
        </div>
      </div>
    </div>
    <aside title={t.safetyDetail} aria-label={t.safetyDetail}><Icon name="info"/><span>{t.safety}</span></aside>
  </footer>
}
