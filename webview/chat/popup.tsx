import type { ComponentChildren } from 'preact'
import { useLayoutEffect, useRef, useState } from 'preact/hooks'

export function Popup({ id, title, label, children }: {
  id: string; title: string; label: ComponentChildren; children: ComponentChildren
}) {
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const [mode, set] = useState<'closed' | 'peek' | 'pinned'>('closed')
  const visible = mode !== 'closed'
  const peek = () => { if (!visible) set('peek') }
  useLayoutEffect(() => {
    if (!visible) return
    const button = trigger.current!, node = panel.current!
    const list = button.closest('main')
    const position = () => {
      const rect = button.getBoundingClientRect()
      const bounds = list?.getBoundingClientRect()
      if (rect.bottom <= (bounds?.top ?? 0) || rect.top >= (bounds?.bottom ?? innerHeight)) return set('closed')
      node.style.left = Math.max(8, Math.min(rect.left, innerWidth - node.offsetWidth - 8)) + 'px'
      node.style.top = (rect.bottom + node.offsetHeight > innerHeight ? rect.top - node.offsetHeight : rect.bottom) + 'px'
    }
    const outside = (e: Event) => {
      if (!root.current?.contains(e.target as Node)) set('closed')
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      button.focus({ preventScroll: true })
      set('closed')
    }
    position()
    document.addEventListener('pointerdown', outside)
    document.addEventListener('scroll', position, true)
    document.addEventListener('keydown', escape)
    window.addEventListener('resize', position)
    const leave = () => set('closed')
    window.addEventListener('blur', leave)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('scroll', position, true)
      document.removeEventListener('keydown', escape)
      window.removeEventListener('resize', position)
      window.removeEventListener('blur', leave)
    }
  }, [visible])
  return <div class="popup" ref={root} onMouseEnter={peek} onMouseLeave={() => {
    if (mode === 'peek' && !root.current?.contains(document.activeElement)) set('closed')
  }} onFocusIn={peek} onFocusOut={e => {
    if (!root.current?.contains(e.relatedTarget as Node)) set('closed')
  }}>
    <button ref={trigger} title={title} aria-expanded={visible} aria-controls={id}
      onClick={() => set(mode === 'pinned' ? 'closed' : 'pinned')}>{label}</button>
    <div class="flyout" ref={panel} id={id} hidden={!visible} onClick={() => set('closed')}>{children}</div>
  </div>
}
