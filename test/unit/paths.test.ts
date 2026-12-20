import { expect, it } from 'vitest'
import { lstat, mkdir, readFile, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { homeRoot, linkConfig, mirrorCodexConfig, prepareDirectory } from '../../src/core/paths'
import { home } from './helpers'

it('tạo home riêng và chặn traversal, link nguồn ngoài danh sách và link đích', async () => {
  const root = homeRoot('~/profiles', home)
  const dir = await prepareDirectory(root, 'claude', randomUUID())
  if (process.platform !== 'win32') expect((await lstat(dir)).mode & 0o777).toBe(0o700)
  await expect(prepareDirectory(root, 'claude', '..')).rejects.toThrow()
  await expect(linkConfig('claude', home, dir, '.credentials.json')).rejects.toThrow()
  await writeFile(join(home, 'settings.json'), '{}')
  expect(await linkConfig('claude', home, dir, 'settings.json')).toBe(true)
  expect(await readFile(join(dir, 'settings.json'), 'utf8')).toBe('{}')
  expect(await linkConfig('claude', home, dir, 'settings.json')).toBe(false)
  if (process.platform !== 'win32') {
    await symlink(join(home, 'settings.json'), join(home, 'CLAUDE.md'))
    expect(await linkConfig('claude', home, dir, 'CLAUDE.md')).toBe(true)
    await writeFile(join(home, '.credentials.json'), '{}')
    await symlink(join(home, '.credentials.json'), join(home, 'skills'))
    await expect(linkConfig('claude', home, dir, 'skills')).rejects.toThrow()
    await symlink(home, join(root, 'codex'))
    await expect(prepareDirectory(root, 'codex', randomUUID())).rejects.toThrow()
  }
})

it('mirror giữ bản cũ nếu nguồn rỗng và không ghi ngược vào nguồn', async () => {
  const dir = join(home, 'copy')
  await mkdir(dir)
  await writeFile(join(home, 'config.toml'), 'first')
  await mirrorCodexConfig(home, dir)
  await writeFile(join(home, 'config.toml'), '')
  await expect(mirrorCodexConfig(home, dir)).rejects.toThrow()
  expect(await readFile(join(dir, 'config.toml'), 'utf8')).toBe('first')
})

it('mở rộng homeRoot kể cả cách viết Windows, không lấy home thật làm thư mục quản lý', () => {
  for (const path of ['~', '$HOME', '~\\.agent-accounts', '$HOME/.agent-accounts', '\${env:HOME}/.agent-accounts']) {
    expect(homeRoot(path, home)).toBe(join(home, '.agent-accounts'))
  }
  expect(() => homeRoot('relative', home)).toThrow()
})

it.skipIf(process.platform === 'win32')('phân biệt thiếu, symlink dotfiles, symlink đích và credential', async () => {
  const source = join(home, 'source')
  const dest = join(home, 'dest')
  await mkdir(source)
  expect(await mirrorCodexConfig(source, dest)).toBe('missing')
  await writeFile(join(source, 'dotfile'), 'config')
  await symlink('dotfile', join(source, 'config.toml'))
  await mirrorCodexConfig(source, dest)
  expect(await readFile(join(dest, 'config.toml'), 'utf8')).toBe('config')
  const linked = join(home, 'linked')
  await mkdir(linked)
  await symlink(join(source, 'dotfile'), join(linked, 'config.toml'))
  await expect(mirrorCodexConfig(source, linked)).rejects.toThrow()
})
