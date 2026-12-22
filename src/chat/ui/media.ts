import type { ContentBlock, ToolCallContent } from '@agentclientprotocol/sdk/unstable'
import { constants } from 'node:fs'
import { open, stat } from 'node:fs/promises'
import { extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { safePath } from '../../core/safePath'

const imageLimit = 5 * 1024 * 1024
const retainedLimit = 20 * 1024 * 1024
const sourceLimit = 256
const sideLimit = 8192
const pixelLimit = 16 * 1024 * 1024
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
type Mime = 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif'
const mimeTypes: Record<Mime, true> = {
  'image/png': true, 'image/jpeg': true, 'image/webp': true, 'image/gif': true
}
const extensions: Partial<Record<string, Mime>> = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp'
}
const fileScheme = /^file:\//i

function mime(value: string): Mime | undefined {
  const lower = value.toLowerCase()
  if (Object.hasOwn(mimeTypes, lower)) return lower as Mime
}

function imageDimensions(width: number, height: number) {
  return width > 0 && height > 0 && width <= sideLimit && height <= sideLimit && width * height <= pixelLimit
}

function jpeg(bytes: Buffer) {
  // Walk marker segments up to the start-of-frame dimensions, never into scan data.
  const end = bytes.length - 2
  let offset = 2
  while (offset < end && bytes[offset++] === 0xff) {
    while (offset < end && bytes[offset] === 0xff) offset++
    const marker = bytes[offset++]
    if (!marker || marker === 0xd8 || marker === 0xd9 || marker === 0xda || offset + 2 > end) return false
    if (marker === 1 || (marker >= 0xd0 && marker <= 0xd7)) continue
    const length = bytes.readUInt16BE(offset)
    if (length < 2 || offset + length > end) return false
    if ((marker & 0xf0) === 0xc0 && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return length >= 8 && imageDimensions(bytes.readUInt16BE(offset + 5), bytes.readUInt16BE(offset + 3))
    }
    offset += length
  }
  return false
}

function colorTableSize(flags: number) {
  return flags & 0x80 ? 3 * (2 << (flags & 7)) : 0
}

function gif(bytes: Buffer) {
  const width = bytes.readUInt16LE(6), height = bytes.readUInt16LE(8)
  if (!imageDimensions(width, height)) return false
  let offset = 13 + colorTableSize(bytes[10])
  let hasFrame = false
  while (offset < bytes.length) {
    const block = bytes[offset++]
    if (block === 0x3b) return hasFrame && offset === bytes.length
    if (block === 0x2c) {
      if (offset + 9 > bytes.length) return false
      const left = bytes.readUInt16LE(offset), top = bytes.readUInt16LE(offset + 2)
      const w = bytes.readUInt16LE(offset + 4), h = bytes.readUInt16LE(offset + 6)
      if (!w || !h || left + w > width || top + h > height) return false
      offset += 10 + colorTableSize(bytes[offset + 8]) // descriptor, color table, LZW code size
      hasFrame = true
    } else if (block === 0x21) offset++ // extension label
    else return false
    while (offset < bytes.length) {
      const length = bytes[offset++]
      if (!length) break
      offset += length
    }
  }
  return false
}

function raster(bytes: Buffer): Mime | undefined {
  const size = bytes.length
  if (size >= 8 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff &&
      bytes[size - 2] === 0xff && bytes[size - 1] === 0xd9 && jpeg(bytes)) return 'image/jpeg'
  if (size < 14) return
  const tag = (value: string, start = 0) => bytes.toString('latin1', start, start + value.length) === value
  if (size >= 45 && bytes.subarray(0, png.length).equals(png) && bytes.readUInt32BE(8) === 13 &&
      tag('IHDR', 12) && imageDimensions(bytes.readUInt32BE(16), bytes.readUInt32BE(20)) &&
      bytes.readUInt32BE(size - 12) === 0 && tag('IEND', size - 8)) return 'image/png'
  if ((tag('GIF87a') || tag('GIF89a')) && bytes[size - 1] === 0x3b && gif(bytes)) return 'image/gif'
  if (size >= 20 && tag('RIFF') && bytes.readUInt32LE(4) === size - 8 && tag('WEBP', 8)) {
    const chunk = bytes.readUInt32LE(16)
    if (!chunk || 20 + chunk + (chunk & 1) > size) return
    if (chunk === 10 && tag('VP8X', 12) &&
        imageDimensions(bytes.readUIntLE(24, 3) + 1, bytes.readUIntLE(27, 3) + 1)) return 'image/webp'
    if (chunk >= 10 && tag('VP8 ', 12) && !(bytes[20] & 1) &&
        bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a &&
        imageDimensions(bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff)) return 'image/webp'
    if (chunk >= 5 && tag('VP8L', 12) && bytes[20] === 0x2f) {
      const dimensions = bytes.readUInt32LE(21)
      if (imageDimensions((dimensions & 0x3fff) + 1, ((dimensions >>> 14) & 0x3fff) + 1)) return 'image/webp'
    }
  }
}

function isLocalPath(path: string) {
  if (!path || /\p{Cc}/u.test(path) || /^[\\/]{2}/.test(path)) return false
  return process.platform === 'win32' && /^[a-z]:[\\/]/i.test(path) ? !path.slice(2).includes(':') : !path.includes(':')
}

export function localImagePath(value: string, resourceLink = false) {
  if (!value || value.length > 4096 || /\p{Cc}/u.test(value)) return
  try {
    if (fileScheme.test(value)) {
      if (/[?#\\]/.test(value)) return
      const url = new URL(value)
      if (url.hostname) return
      const path = fileURLToPath(url)
      if (isLocalPath(path)) return path
    } else if (!resourceLink) {
      const path = decodeURIComponent(value)
      if (isLocalPath(path)) return path
    }
  } catch { /* malformed URL or percent encoding */ }
}

export type ImageSource = { bytes: Buffer; mime: Mime } | { path: string; mime?: Mime }
type StoredImage = { source: ImageSource; label?: string }

function image(block: ContentBlock, space: number): StoredImage | undefined {
  if (block.type === 'image') {
    const format = mime(block.mimeType)
    const data = block.data
    if (!format || !data || data.length % 4 || data.length > Math.ceil(Math.min(imageLimit, space) / 3) * 4) return
    const size = data.length / 4 * 3 - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0)
    if (size > imageLimit || size > space || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return
    const bytes = Buffer.from(data, 'base64')
    if (raster(bytes) === format) return { source: { bytes, mime: format } }
  } else if (block.type === 'resource_link') {
    const path = localImagePath(block.uri, true)
    if (!path || (block.size != null && (block.size <= 0 || block.size > imageLimit))) return
    const format = block.mimeType == null ? extensions[extname(path).toLowerCase()] : mime(block.mimeType)
    if (!format) return
    const name = block.title || block.name
    const label = name === path || name === block.uri ? undefined : name.slice(0, 256).replace(/[\p{Cc}\p{Cf}]/gu, '')
    return { source: { path, mime: format }, ...(label && { label }) }
  }
}

export class TranscriptImages {
  private readonly items = new Map<number, StoredImage[]>()
  private bytes = 0
  private sources = 0
  private revision = 0

  get(id: number, index: number) { return this.items.get(id)?.[index]?.source }

  replace(id: number, content: ContentBlock | ToolCallContent[]) {
    const before = this.items.get(id)
    if (before) {
      this.items.delete(id)
      this.sources -= before.length
      for (const { source } of before) if ('bytes' in source) this.bytes -= source.bytes.length
    }
    let images: StoredImage[] | undefined
    for (const item of Array.isArray(content) ? content : [content]) {
      if (this.sources >= sourceLimit) break
      const block = item.type === 'content' ? item.content : item
      if (block.type !== 'image' && block.type !== 'resource_link') continue
      const entry = image(block, retainedLimit - this.bytes)
      if (!entry) continue
      images ??= []
      images.push(entry)
      this.sources++
      if ('bytes' in entry.source) this.bytes += entry.source.bytes.length
    }
    if (!images) return
    this.items.set(id, images)
    const revision = this.revision++
    return images.map(({ label }) => label === undefined ? { revision } : { label, revision })
  }
}

export async function imageDataUrl(source: ImageSource, cwd: string, current: () => boolean) {
  if (!current()) return
  if ('bytes' in source) return `data:${source.mime};base64,${source.bytes.toString('base64')}`
  try {
    const path = await safePath(source.path, cwd, [])
    if (!path || !isLocalPath(path) || !current()) return
    // Do not follow a newly substituted link at the final path, or block on a substituted pipe.
    const fd = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    try {
      if (!current()) return
      const info = await fd.stat()
      if (!info.isFile() || !info.size || info.size > imageLimit ||
          await safePath(source.path, cwd, []) !== path || !current()) return
      const linked = await stat(path)
      if (linked.dev !== info.dev || linked.ino !== info.ino || !current()) return
      const bytes = Buffer.allocUnsafe(info.size)
      let offset = 0
      while (offset < bytes.length) {
        const { bytesRead } = await fd.read(bytes, offset, bytes.length - offset, offset)
        if (!bytesRead || !current()) return
        offset += bytesRead
      }
      const format = raster(bytes)
      if (!format || (source.mime && source.mime !== format)) return
      const after = await fd.stat()
      if (after.size !== info.size || after.mtimeMs !== info.mtimeMs ||
          await safePath(source.path, cwd, []) !== path || !current()) return
      return `data:${format};base64,${bytes.toString('base64')}`
    } finally { await fd.close() }
  } catch { /* missing, inaccessible, or changed file */ }
}
