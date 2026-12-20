export function fileLinks(text: string) {
  // A quote before the filename permits spaces. Otherwise stop at a
  // whitespace or stack-trace delimiter and keep a Windows drive prefix.
  const pattern = /(?:^|[\s(\[])(("(?:[A-Za-z]:)?[^":\r\n]+")|('(?:[A-Za-z]:)?[^':\r\n]+')|(?:[A-Za-z]:[\\/])?[^\s(\[:<>"'\x60][^\s:<>"'\x60]*):([1-9]\d{0,8})(?::([1-9]\d{0,8}))?(?=$|[\s,;.)\]"'\x60]|:(?!\d))/gu
  return Array.from(text.matchAll(pattern), m => {
    const end = m.index! + m[0].length
    const path = m[2] || m[3] ? m[1].slice(1,-1) : m[1]
    const value = m[1] + ':' + m[4] + (m[5] ? ':' + m[5] : '')
    return { path, line: Number(m[4]), column: Number(m[5] ?? 1), value, start: end - value.length, end }
  })
}

export function externalUrl(text: string) {
  if (!/^https?:\/\//i.test(text) || /[\p{Cc}\\]/u.test(text)) return
  try {
    const url = new URL(text)
    if (url.hostname && !url.username && !url.password) return url.href
  } catch { /* malformed link */ }
}

interface Key {
  key: string
  code?: string
  ctrlKey: boolean
  metaKey: boolean
  altKey: boolean
  shiftKey: boolean
}
function bindingKey(event: Key) {
  const key = event.key.toLowerCase()
  if (/^[a-z0-9`]$/.test(key)) return key
  const code = event.code?.toLowerCase()
  return code === 'backquote' ? '`' : code?.match(/^(?:key|digit)([a-z0-9])$/)?.[1] ?? key
}

export function passthrough(event: Key, bindings: string[], mac: boolean) {
  const chord = [event.ctrlKey && 'ctrl', event.metaKey && 'cmd', event.altKey && 'alt',
    event.shiftKey && 'shift', bindingKey(event)].filter(Boolean).sort().join('+')
  return bindings.some(binding => binding.toLowerCase().replace('ctrlcmd', mac ? 'cmd' : 'ctrl')
    .split('+').map(part => part.trim()).sort().join('+') === chord)
}
