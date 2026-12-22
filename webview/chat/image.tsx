import type { ComponentChildren } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { Icon, format, send, t } from './common'

type Reference = { tab: string; label?: string } & ({ path: string } | { id: string; index?: number })

/** Opens an image in a dialog. `children` replace the thumbnail on the button. */
export function Picture({ src, label, onError, children }: { src: string; label: string; onError?: () => void; children?: ComponentChildren }) {
  const dialog = useRef<HTMLDialogElement>(null)
  return <span class="picture">
    <button class="picture-open" title={t.enlargeImage} aria-label={format(t.enlargeNamedImage, label)}
      onClick={() => dialog.current?.showModal()}>{children ?? <img src={src} alt={label} onError={onError}/>}</button>
    <dialog ref={dialog} closedby="any" class="picture-viewer" aria-label={label}>
      <span class="picture-caption"><strong>{label}</strong>
        <button aria-label={t.dismiss} title={t.dismiss} onClick={() => dialog.current?.close()}><Icon name="close"/></button>
      </span>
      <img src={src} alt={label} loading="lazy"/>
    </dialog>
  </span>
}

export function ImagePreview({ tab, label = t.image, ...reference }: Reference) {
  const path = 'path' in reference ? reference.path : undefined
  const id = 'id' in reference ? reference.id : undefined
  const index = 'index' in reference ? reference.index : undefined
  const [requested, request] = useState(path === undefined)
  const [src, setSrc] = useState<string | null>()
  const anchor = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!requested) return
    let stop: (() => void) | undefined
    const load = () => {
      const request = crypto.randomUUID()
      const receive = ({ data }: MessageEvent) => {
        if (data?.type !== 'image' || data.tab !== tab || data.request !== request) return
        stop?.()
        setSrc(typeof data.src === 'string' && /^data:image\/(?:png|jpeg|webp|gif);base64,/.test(data.src) ? data.src : null)
      }
      const timeout = window.setTimeout(() => { stop?.(); setSrc(null) }, 10000)
      stop = () => { window.clearTimeout(timeout); window.removeEventListener('message', receive) }
      window.addEventListener('message', receive)
      if (path !== undefined) send({ type: 'image', tab, request, path })
      else send({ type: 'image', tab, request, id: id!, ...(index === undefined ? {} : { index }) })
    }
    // An explicit click loads local Markdown images. ACP images load when read.
    if (path !== undefined) load()
    else {
      const observer = new IntersectionObserver(entries => {
        if (!entries.some(e => e.isIntersecting)) return
        observer.disconnect()
        load()
      }, { rootMargin: '120px' })
      observer.observe(anchor.current!)
      return () => { observer.disconnect(); stop?.() }
    }
    return () => stop?.()
  }, [requested, tab, path, id, index])
  return <span class="response-image" ref={anchor}>
    {!requested ? <button class="preview-image" title={t.previewImage} onClick={() => request(true)}>
      <Icon name="file-media"/>{label} <span>{t.previewImage}</span></button> :
      src ? <Picture src={src} label={label} onError={() => setSrc(null)}/> :
        <span class="image-status" role="status">{src === null ? format(t.unavailableImage, label) : t.loading}</span>}
  </span>
}
