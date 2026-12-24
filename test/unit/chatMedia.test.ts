import { randomUUID } from 'node:crypto'
import { mkdir, rm, symlink, truncate, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { validate } from '../../src/chat/protocol'
import { imageDataUrl, localImagePath } from '../../src/chat/ui/media'
import { tail } from '../../src/chat/agentLogs'
import { home } from './helpers'

const base = join(home, 'media')
const cwd = join(base, 'workspace')
const pixel = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j9S8AAAAASUVORK5CYII='
const raster = Buffer.from(pixel, 'base64')
const dataUrl = 'data:image/png;base64,' + pixel
const current = () => true

afterEach(() => rm(base, { recursive: true, force: true }))

it('serves real workspace raster data but not oversized, mislabeled or out-of-workspace files', async () => {
  await mkdir(cwd, { recursive: true })
  const path = localImagePath('tiny%20plot.png')!
  await writeFile(join(cwd, path), raster)
  await writeFile(join(base, 'outside.png'), raster)
  await writeFile(join(cwd, 'wrong.png'), 'not an image')
  await writeFile(join(cwd, 'large.png'), raster)
  await truncate(join(cwd, 'large.png'), 5 * 1024 * 1024 + 1)
  const oversized = Buffer.from(raster)
  oversized.writeUInt32BE(4097, 16)
  oversized.writeUInt32BE(4096, 20)
  await writeFile(join(cwd, 'too-many-pixels.png'), oversized)
  expect(await imageDataUrl({ path }, cwd, current)).toBe(dataUrl)
  for (const path of ['wrong.png', 'large.png', 'too-many-pixels.png', '../outside.png'])
    expect(await imageDataUrl({ path }, cwd, current)).toBeUndefined()
  expect(await imageDataUrl({ path, mime: 'image/jpeg' }, cwd, current)).toBeUndefined()
})

it.skipIf(process.platform === 'win32')('refuses a workspace symlink to a raster outside the session', async () => {
  await mkdir(cwd, { recursive: true })
  await writeFile(join(base, 'outside.png'), raster)
  await symlink('../outside.png', join(cwd, 'alias.png'))
  expect(await imageDataUrl({ path: 'alias.png' }, cwd, current)).toBeUndefined()
})

it('reads only the end of a task output, never a link or an older file', async () => {
  const dir = join(home, 'tasks')
  await mkdir(dir, { recursive: true })
  const path = (id: string) => join(dir, id + '.output')
  await writeFile(path('a'), '\u001b[32mReviewing src/\u001b[0m\n')
  expect(await tail(path('a'))).toBe('Reviewing src/')
  expect(await tail(path('a'), Date.now() + 60000)).toBeUndefined()
  await writeFile(path('b'), 'x'.repeat(9000) + '\nlast line\n')
  expect(await tail(path('b'))).toBe('last line')
  // The cut falls inside a two-byte character.
  await writeFile(path('cut'), 'a' + 'é'.repeat(5000))
  expect(await tail(path('cut'))).toMatch(/^é+$/)
  await writeFile(path('empty'), '')
  expect(await tail(path('empty'))).toBe('')
  await symlink(path('a'), path('link'))
  expect(await tail(path('link'))).toBeUndefined()
  expect(await tail(path('missing'))).toBeUndefined()
  const tab = randomUUID()
  expect(validate({ type: 'task', tab, id: 'b77ihue1l' })).toBe(true)
  for (const id of ['../a', '', 'a'.repeat(65), 1]) expect(validate({ type: 'task', tab, id })).toBe(false)
  expect(validate({ type: 'nudge', tab })).toBe(true)
  expect(validate({ type: 'nudge', tab, id: 'a' })).toBe(false)
  expect(validate({ type: 'steer', tab, id: 'a' })).toBe(true)
  expect(validate({ type: 'steer', tab, id: 'a', change: 'Only src' })).toBe(true)
  for (const extra of [{ change: ' ' }, { change: 'x'.repeat(8001) }, { other: 1 }]) expect(validate({ type: 'steer', tab, id: 'a', ...extra })).toBe(false)
})

it('accepts only unambiguous image and chart asset requests', () => {
  const image = { type: 'image', tab: randomUUID(), request: randomUUID() }
  expect(validate({ ...image, id: '1', index: 0 })).toBe(true)
  expect(validate({ ...image, path: 'plot.png' })).toBe(true)
  expect(validate({ ...image, path: 'plot.png', id: '0' })).toBe(false)
  expect(validate({ ...image, id: '01' })).toBe(false)
  expect(validate({ ...image, id: '1', index: -1 })).toBe(false)
  const open = { type: 'openImage', tab: randomUUID(), label: 'Chart' }
  for (const src of ['data:image/png;base64,iVBORw==', 'data:image/svg+xml;charset=utf-8,%3Csvg%2F%3E']) expect(validate({ ...open, src })).toBe(true)
  for (const src of ['https://a.b/c.png', 'file:///c.png', 'data:text/html;base64,AAAA', 'data:image/png;base64,' + 'A'.repeat(7_100_000)]) {
    expect(validate({ ...open, src })).toBe(false)
  }
  const diagram = { type: 'diagram:load', request: randomUUID() }
  expect(validate(diagram)).toBe(true)
  expect(validate({ ...diagram, path: 'other.html' })).toBe(false)
})
