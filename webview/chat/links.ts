import { fileLinks } from '../../src/core/links'

// The webview never navigates. The host checks the real file or confirms
// the external URL before opening it.
export function target(href: string) {
  if (!href || href.length > 4096 || /[\p{Cc}]/u.test(href)) return
  if (/^https?:\/\//i.test(href)) return href
  if (/^file:\/\//i.test(href)) {
    try {
      const uri = new URL(href)
      if (uri.host || uri.search) return
      href = uri.pathname.replace(/^\/(?=[a-z]:\/)/i, '') + uri.hash
    } catch { return }
  }
  if (/^(?![a-z]:[\\/])[a-z][\w+.-]*:(?!\d+(?::\d+)?$)/i.test(href) || href.startsWith('//')) return
  let value
  try { value = decodeURIComponent(href) } catch { return }
  if (/[\p{Cc}"]/u.test(value)) return
  const parts = /^(.+?)(?:#L(\d+)(?:-L?\d+)?|:(\d+)(?::(\d+))?)?$/.exec(value)
  if (!parts || /[?#]/.test(parts[1])) return
  const [, path, anchor, line, column] = parts
  const link = '"' + path + '":' + (anchor || line || 1) + (column ? ':' + column : '')
  if (link.length <= 4096 && fileLinks(link)[0]?.value === link) return link
}
