import { render } from 'preact'
import type { ChangesMessage } from '../src/chat/changes'
import type { FileIcons } from '../src/ui/fileIcons'
import { Birds } from './birds'
import './changes.css'

declare function acquireVsCodeApi(): { postMessage(message: string): void; getState(): string[] | undefined; setState(closed: string[]): void }
const api = acquireVsCodeApi()
const closed = new Set(api.getState())

const colors: Record<string, string> = {
  TS: 'blue', TSX: 'blue', JS: 'blue', JSX: 'blue', MJS: 'blue', CJS: 'blue', PY: 'blue', SH: 'blue',
  CSS: 'purple', SCSS: 'purple', LESS: 'purple', HTML: 'purple',
  MD: 'green', MDX: 'green', TXT: 'green', RST: 'green',
  JSON: 'orange', JSONC: 'orange', YAML: 'orange', YML: 'orange', TOML: 'orange', XML: 'orange', INI: 'orange'
}

let files: FileIcons
const fonts = new Set<string>()
/** The same icon as in the Explorer. A theme without icons leaves the letters of the file type. */
function FileIcon({ name }: { name: string }) {
  const icon = files.icons[files.names[name]]
  if (!icon) return <Badge name={name}/>
  if ('src' in icon) return <img class="file-icon" src={icon.src} alt=""/>
  return <span class="file-icon" aria-hidden="true" style={{ fontFamily: 'icons-' + icon.font, fontSize: icon.size, color: icon.color }}>{icon.char}</span>
}

function receive(message: ChangesMessage) {
  files = message.files
  for (const [id, data] of Object.entries(files.fonts)) {
    if (fonts.has(id)) continue
    fonts.add(id)
    document.fonts.add(new FontFace('icons-' + id, Uint8Array.from(atob(data), c => c.charCodeAt(0))))
  }
  render(<><Birds {...message}/><List {...message}/></>, document.body)
}

function Badge({ name }: { name: string }) {
  const dot = name.lastIndexOf('.')
  const ext = dot > 0 ? name.slice(dot + 1).toUpperCase() : ''
  const tint = colors[ext] ? `var(--vscode-charts-${colors[ext]}, var(--muted))` : 'var(--muted)'
  return <span class="badge" aria-hidden="true" style={{ '--tint': tint }}>{ext.slice(0, 4) || '•'}</span>
}

function Counts({ edits }: { edits: { added: number; removed: number }[] }) {
  const added = edits.reduce((n, e) => n + e.added, 0), removed = edits.reduce((n, e) => n + e.removed, 0)
  if (!added && !removed) return null
  return <span class="counts">
    {added > 0 && <span class="added">+{added}</span>}
    {removed > 0 && <span class="removed">−{removed}</span>}
  </span>
}

function List({ groups, empty }: Pick<ChangesMessage, 'groups' | 'empty'>) {
  if (!groups.length) return <p>{empty}</p>
  return <>{groups.map(({ key, title, provider, agent, files, steps }) =>
    <details key={key} open={!closed.has(key)} onToggle={e => {
      if (e.currentTarget.open) closed.delete(key)
      else closed.add(key)
      api.setState([...closed])
    }}>
      <summary title={`${title}\n${agent} · ${files}`}>
        <i class={provider} role="img" aria-label={agent}/>
        <strong>{title}</strong>
        <Counts edits={steps.flatMap(s => s.edits)}/>
      </summary>
      {steps.map(({ note, edits }) => <section key={edits[0].key}>
        {note && <p id={edits[0].key} title={note}>{note}</p>}
        {edits.map(edit => <button key={edit.key}
          title={(edit.folder && edit.folder + '/') + edit.name + (edit.positionLabel ? '\n' + edit.positionLabel : '')}
          aria-describedby={[edit.positionLabel && 'position-' + edit.key, note && edits[0].key].filter(Boolean).join(' ') || undefined}
          onClick={() => api.postMessage(edit.key)}>
          <FileIcon name={edit.name}/>
          <span class="name">{edit.name}</span>
          {edit.position && <span class="position" aria-hidden="true">{edit.position}</span>}
          {edit.positionLabel && <span hidden id={'position-' + edit.key}>{edit.positionLabel}</span>}
          {edit.folder && <span class="folder"><span>{edit.folder}</span></span>}
          <Counts edits={[edit]}/>
        </button>)}
      </section>)}
    </details>)}</>
}

window.addEventListener('message', ({ data }: MessageEvent<ChangesMessage>) => receive(data))
api.postMessage('ready')
