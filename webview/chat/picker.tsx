import type { ComponentChildren } from 'preact'
import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { commandList } from '../../src/chat/commands'
import type { Choice, Tab } from '../../src/chat/protocol'
import { choiceName } from './reader'
import { providerNames } from '../../src/core/types'
import { Icon, recentModels, rememberModel, send, t } from './common'

export function Picker({ active, children, layout, onLeave }: {
  active: number; children: ComponentChildren; layout?: 'catalog' | 'mode-picker'; onLeave?: () => void
}) {
  const panel = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const node = panel.current!
    const anchor = node.closest('.composer')!
    const position = () => {
      const { top, bottom } = anchor.getBoundingClientRect()
      const above = top - 12
      const below = innerHeight - bottom - 12
      const up = above >= below
      node.style.maxHeight = Math.max(0, Math.min(up ? above : below, 360)) + 'px'
      node.style.top = up ? 'auto' : bottom + 5 + 'px'
      node.style.bottom = up ? innerHeight - top + 5 + 'px' : 'auto'
    }
    position()
    const observer = new ResizeObserver(position)
    observer.observe(anchor)
    observer.observe(anchor.closest('footer')!)
    observer.observe(document.querySelector('main')!)
    window.addEventListener('resize', position)
    document.addEventListener('scroll', position, true)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', position)
      document.removeEventListener('scroll', position, true)
    }
  }, [])
  useLayoutEffect(() => {
    const list = panel.current!.querySelector('[role=listbox]')!
    const selected = list.querySelector<HTMLElement>('#option-' + active)
    if (active <= 0) list.scrollTop = 0
    else selected?.scrollIntoView({ block: 'nearest' })
  }, [active])
  return <div class={layout ? 'picker ' + layout : 'picker'} ref={panel} onMouseDown={e => {
    if (!(e.target instanceof HTMLInputElement)) e.preventDefault()
  }} onFocusOut={onLeave && (e => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onLeave()
  })}>{children}</div>
}

export type Setting = 'mode' | 'model'
const modeLooks: Record<string, readonly [keyof typeof t.modeDetails, string]> = {
  default: ['manual', 'shield'], plan: ['plan', 'checklist'],
  'read-only': ['readOnly', 'lock'], 'workspace-write': ['workspaceWrite', 'folder-opened'],
  acceptEdits: ['acceptEdits', 'code'], 'accept-edits': ['acceptEdits', 'code'],
  auto: ['auto', 'zap'], agent: ['autoReview', 'zap']
}

function modeAppearance(id: string, fallback = id) {
  const look = Object.hasOwn(modeLooks, id) ? modeLooks[id] : undefined
  return look ? { icon: look[1], ...t.modeDetails[look[0]] } : { icon: 'shield', label: fallback, description: '' }
}

export function Choices({ current, setting, open, close, disabled }: {
  current: Tab; setting?: Setting; open: (name: Setting) => void; close: (restore: boolean) => void; disabled: boolean
}) {
  const { header: h, status } = current
  const model = choiceName(h.models, h.model) ?? t.model
  const effort = h.effort
  const effortIndex = effort?.choices.findIndex(choice => choice.id === effort.current) ?? -1
  const level = effort?.choices[effortIndex]?.name
  const modelLabel = level ? `${model} · ${t.effort}: ${level}` : model
  const mode = h.modes?.length ? modeAppearance(h.mode ?? '', t.mode) : undefined
  const confirmed = status === 'idle' && h.models?.some(choice => choice.id === h.model) ? h.model : undefined
  useLayoutEffect(() => {
    if (confirmed) rememberModel(h.provider, confirmed)
  }, [h.provider, confirmed])
  return <div class="choices">
    <button class="model" aria-label={t.model + ' · ' + modelLabel} title={modelLabel} disabled={disabled}
      aria-expanded={setting === 'model'} onClick={() => open('model')}>
      <i aria-hidden="true" class={'brand ' + h.provider}/><span class="model-name">{model}</span>
      {level && <span class="model-effort">{level}</span>}<Icon name="chevron-down"/>
    </button>
    {mode && <button class="mode-chip" aria-label={t.mode + ' · ' + mode.label} title={t.actions.mode}
      aria-haspopup="listbox" aria-expanded={setting === 'mode'} disabled={disabled} onClick={() => open('mode')}>
      <Icon name={mode.icon}/><span>{mode.label}</span><Icon name="chevron-down"/>
    </button>}
    {setting && <SettingsPicker key={setting} {...{ current, setting, close, disabled, effortIndex }}/>}
  </div>
}


function Effort({ current: { header: h, id: tab }, index, disabled, escape }: {
  current: Tab; index: number; disabled: boolean; escape: () => void
}) {
  const effort = h.effort
  if (!effort || index < 0) return null
  const { choices, id } = effort
  const max = choices.length - 1
  const level = choices[index].name
  const locked = disabled || !max
  return <div class="effort-control">
    <Icon name="lightbulb"/><span aria-hidden={!!max}>{t.effort}</span>
    <div class="effort-rail" style={{ '--effort-fill': (max ? index * 100 / max : 0) + '%' }}
      title={t.effort + ' · ' + level}>
      <div class="effort-ticks" aria-hidden="true">
        {choices.map((choice, i) => <i key={choice.id} class={i === index ? 'current' : ''}/>)}
      </div>
      <span class="effort-reading" aria-hidden={!!max}><strong>{level}</strong></span>
      {!!max && <input key={h.model} type="range" min={0} max={max} value={index}
        aria-label={t.effort} aria-valuetext={level} aria-disabled={locked}
        onKeyDown={e => {
          if (e.key === 'Escape') { e.preventDefault(); escape() }
        }}
        onInput={e => { if (locked) e.currentTarget.valueAsNumber = index }}
        onChange={e => {
          const choice = choices[e.currentTarget.valueAsNumber]
          // The slider displays the acknowledged level, even if the request is rejected.
          e.currentTarget.valueAsNumber = index
          if (!locked && choice && choice.id !== effort.current) send({ type: 'setOption', tab, id, value: choice.id })
        }}/>}
    </div>
  </div>
}

function SettingsPicker({ current: session, setting, close, disabled, effortIndex }: {
  current: Tab; setting: Setting; close: (restore: boolean) => void; disabled: boolean; effortIndex: number
}) {
  const { header: h, id: tab } = session
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [query, search] = useState('')
  const [row, setRow] = useState(-1)
  const current = h[setting]
  const optionId = h.modelOption
  const isMode = setting === 'mode'
  const options = isMode ? h.modes ?? [] : optionId ? h.models ?? [] : []
  const needle = query.trim().toLowerCase()
  const recent = setting === 'model' && !needle ? recentModels(h.provider).flatMap(id => {
    const match = options.find(o => o.id === id)
    return match ? [match] : []
  }) : []
  const available = options.filter(o => needle
    ? o.name.toLowerCase().includes(needle) || o.id.toLowerCase().includes(needle)
    : !recent.includes(o))
  const results = recent.length ? [...recent, ...available] : available
  const active = Math.min(row < 0 ? Math.max(0, results.findIndex(o => o.id === current)) : row, results.length - 1)
  useLayoutEffect(() => (isMode ? list.current : input.current)?.focus({ preventScroll: true }), [isMode])
  function choose(id: string) {
    if (disabled) return
    if (id !== current) {
      if (setting === 'mode') send({ type: 'setMode', tab, mode: id })
      else if (optionId) send({ type: 'setOption', tab, id: optionId, value: id })
    }
    close(true)
  }
  const activeId = active >= 0 ? 'option-' + active : undefined
  function onKey(e: KeyboardEvent) {
    if (e.isComposing) return
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault()
      if (results.length) setRow((active + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length)
    } else if (e.key === 'Escape' || e.key === 'Enter') {
      e.preventDefault()
      if (e.key === 'Escape') close(true)
      else if (!e.repeat && active >= 0) choose(results[active].id)
    }
  }
  function entries(choices: Choice[], offset: number) {
    return choices.map(({ id, name }, index) => {
      const mode = isMode ? modeAppearance(id, name) : undefined
      const label = mode?.label ?? name
      return <button key={id} id={'option-' + (offset + index)} role="option" aria-selected={id === current}
        class={active === offset + index ? 'highlight' : ''} title={label} tabIndex={-1} disabled={disabled} onClick={() => choose(id)}>
        {mode ? <Icon name={mode.icon}/> : <i aria-hidden="true" class={'brand ' + h.provider}/>}
        {mode ? <span class="mode-caption"><span>{label}</span>{mode.description && <small>{mode.description}</small>}</span> : <span>{label}</span>}
        {id === current && <Icon name="check"/>}
      </button>
    })
  }
  return <Picker active={active} layout={isMode ? 'mode-picker' : 'catalog'} onLeave={() => close(false)}>
    {isMode ? <div class="mode-head"><strong>{t.mode}</strong>
      {options.length > 1 && <small title={t.openModeShortcut}><kbd>Shift</kbd> + <kbd>Tab</kbd></small>}
    </div> : <>
      <div class="catalog-head"><i aria-hidden="true" class={'brand ' + h.provider}/><strong>{t[setting]}</strong>
        <small>{providerNames[h.provider]}</small></div>
      <label><Icon name="search"/><input ref={input} role="combobox" aria-label={t[setting]}
        placeholder={t.searchModels}
        aria-expanded="true" aria-controls="settings-list" aria-activedescendant={activeId}
        value={query} onInput={e => { search(e.currentTarget.value); setRow(0) }} onKeyDown={onKey}/></label>
      <Effort current={session} index={effortIndex} disabled={disabled} escape={() => close(true)}/>
    </>}
    <div id="settings-list" role="listbox" aria-label={t[setting]} ref={list}
      tabIndex={isMode ? 0 : undefined} aria-activedescendant={isMode ? activeId : undefined} onKeyDown={isMode ? onKey : undefined}>
      {!results.length && <small>{options.length ? t.noResults : t.fixed}</small>}
      {recent.length > 0 && <div role="group" aria-label={t.recentModels}>
        <small aria-hidden="true">{t.recentModels}</small>{entries(recent, 0)}
      </div>}
      {setting === 'model' && !needle && available.length > 0
        ? <div role="group" aria-label={t.availableModels}>
          <small aria-hidden="true">{t.availableModels}</small>{entries(available, recent.length)}
        </div>
        : entries(available, recent.length)}
    </div>
    {!isMode && <div class="catalog-foot" aria-hidden="true">
      <span><kbd>↑↓</kbd> <kbd>Enter</kbd> <kbd>Esc</kbd></span>
    </div>}
  </Picker>
}

export function Help({ current, enterToSend, close }: { current: Tab; enterToSend: boolean; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => dialog.current?.showModal(), [])
  return <dialog class="help" closedby="any" ref={dialog} aria-label={t.actions.help} onClose={close}>
    <div class="toolbar"><strong>{t.actions.help}</strong>
      <button aria-label={t.dismiss} onClick={() => dialog.current?.close()}><Icon name="close"/></button></div>
    {commandList(t, current.header.commands).map(({ name, description, action }) =>
      <p key={name}><b>{name}</b> · {action ? t.localCommands : t.sessionCommands}<br/>{description}</p>)}
    <div>{t.shortcuts}</div><div>{enterToSend ? t.enter : t.ctrlEnter}</div>
    <div>{t.hintFile} · {t.hintSelection}</div>
  </dialog>
}
