import type { ComponentChildren } from 'preact'
import { useLayoutEffect, useRef } from 'preact/hooks'

/**
 * A menu that opens next to its button. Put both in one `menu-anchor`.
 * It closes on a click anywhere else, on Escape, and when the user leaves the view.
 */
export function Menu({ label, close, class: name = '', children }: {
  label: string; close: () => void; class?: string; children: ComponentChildren
}) {
  const menu = useRef<HTMLDivElement>(null)
  const latest = useRef(close)
  latest.current = close
  useLayoutEffect(() => {
    const node = menu.current!, anchor = node.parentElement!
    // Open upwards if the menu would end below the view.
    const { bottom, height } = node.getBoundingClientRect()
    node.classList.toggle('above', bottom > innerHeight - 4 && anchor.getBoundingClientRect().top > height + 8)
    const leave = () => latest.current()
    const outside = (e: Event) => { if (!anchor.contains(e.target as Node)) leave() }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        anchor.querySelector<HTMLElement>('[aria-expanded]')?.focus()
        return leave()
      }
      if (e.altKey || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
      const items = [...node.querySelectorAll<HTMLElement>('button:enabled')]
      const at = items.indexOf(document.activeElement as HTMLElement)
      e.preventDefault()
      items[e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : e.key === 'ArrowDown' ? (at + 1) % items.length : (Math.max(at, 0) - 1 + items.length) % items.length]?.focus()
    }
    document.addEventListener('pointerdown', outside, true)
    anchor.addEventListener('keydown', key)
    window.addEventListener('blur', leave)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      anchor.removeEventListener('keydown', key)
      window.removeEventListener('blur', leave)
    }
  }, [])
  return <div class={('action-menu ' + name).trim()} ref={menu} role="group" aria-label={label}
    onClick={e => { if ((e.target as Element).closest('button')) close() }}>{children}</div>
}
