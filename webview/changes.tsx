import { render } from 'preact'
import type { ChangesMessage } from '../src/chat/changes'
import { Birds } from './birds'
import './changes.css'

declare function acquireVsCodeApi(): { postMessage(message: string): void; getState(): string[] | undefined; setState(closed: string[]): void }
const api = acquireVsCodeApi()
const closed = new Set(api.getState())

function Counts({ edits }: { edits: { added: number; removed: number }[] }) {
  return <span class="counts"><b class="added">+{edits.reduce((n, e) => n + e.added, 0)}</b> <b class="removed">−{edits.reduce((n, e) => n + e.removed, 0)}</b></span>
}

function List({ groups, empty }: Pick<ChangesMessage, 'groups' | 'empty'>) {
  if (!groups.length) return <p>{empty}</p>
  return <>{groups.map(({ key, title, provider, agent, files, steps }) =>
    <details key={key} open={!closed.has(key)} onToggle={e => {
      if (e.currentTarget.open) closed.delete(key)
      else closed.add(key)
      api.setState([...closed])
    }}>
      <summary>
        <strong title={title}>{title}</strong>
        <span class="meta"><i class={provider} aria-hidden="true"/><span>{agent} · {files}</span><Counts edits={steps.flatMap(s => s.edits)}/></span>
      </summary>
      {steps.map(({ note, edits }) => <section key={edits[0].key}>
        {note && <p title={note}>{note}</p>}
        {edits.map(edit => <button key={edit.key} title={(edit.folder && edit.folder + '/') + edit.name} onClick={() => api.postMessage(edit.key)}>
          <span class="name">{edit.name}</span><span class="folder">{edit.folder}</span><Counts edits={[edit]}/></button>)}
      </section>)}
    </details>)}</>
}

window.addEventListener('message', ({ data }: MessageEvent<ChangesMessage>) => render(<><Birds {...data}/><List {...data}/></>, document.body))
api.postMessage('ready')
