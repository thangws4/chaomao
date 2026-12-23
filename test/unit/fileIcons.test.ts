import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { IconTheme } from '../../src/ui/fileIcons'
import { home } from './helpers'

const host = vi.hoisted(() => {
  const listeners: ((event: unknown) => void)[] = []
  const on = (listener: (event: unknown) => void) => { listeners.push(listener); return { dispose() {} } }
  return { listeners, chosen: 'pictures' as string | null, ColorThemeKind: { Light: 1, Dark: 2, HighContrast: 3 }, extensions: { all: [] as object[], onDidChange: on },
    window: { activeColorTheme: { kind: 2 }, onDidChangeActiveColorTheme: on },
    workspace: { onDidChangeConfiguration: on, getConfiguration: () => ({ get: () => host.chosen }) } }
})
vi.mock('vscode', () => host)

const theme = (id: string, value: object, more: object = {}) => {
  const folder = join(home, id)
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, 'theme.json'), JSON.stringify(value))
  host.extensions.all.push({ extensionUri: { fsPath: folder }, packageJSON: { contributes: { iconThemes: [{ id, path: './theme.json' }], ...more } } })
  return folder
}

it('dùng đúng icon của theme đang chọn, theo tên, đuôi dài nhất, ngôn ngữ và màu nền', async () => {
  const pictures = theme('pictures', { file: 'file', fileNames: { 'Package.json': 'npm' }, fileExtensions: { ts: 'ts', 'test.ts': 'test', md: 'lost' }, languageIds: { yaml: 'yaml' },
    light: { fileExtensions: { ts: 'ts-light' } },
    iconDefinitions: Object.fromEntries(['file', 'npm', 'ts', 'test', 'yaml', 'ts-light', 'lost'].map(id => [id, { iconPath: './' + id + '.svg' }])) },
  { languages: [{ id: 'yaml', extensions: ['.yml'], filenames: ['.clang-format'] }] })
  for (const id of ['file', 'npm', 'ts', 'test', 'yaml', 'ts-light']) writeFileSync(join(pictures, id + '.svg'), id)
  const letters = theme('letters', { fileExtensions: { ts: 'ts' }, iconDefinitions: { ts: { fontCharacter: '\\E001', fontColor: '#519aba' } }, fonts: [{ id: 'seti', size: '150%', src: [{ path: './seti.woff' }] }] })
  writeFileSync(join(letters, 'seti.woff'), 'font')

  const changed = vi.fn(), icons = new IconTheme(changed)
  const names = ['package.json', 'a.ts', 'a.b.test.ts', 'a.yml', '.clang-format', 'README', 'notes.md', 'constructor']
  const read = async () => {
    changed.mockClear()
    icons.get(names)
    await vi.waitFor(() => expect(changed).toHaveBeenCalledOnce())
    return icons.get(names)
  }
  const value = await read()
  // The picture of notes.md is missing, so the page shows its letters.
  expect(value.names).toEqual({ 'package.json': 'npm', 'a.ts': 'ts', 'a.b.test.ts': 'test', 'a.yml': 'yaml', '.clang-format': 'yaml', README: 'file', constructor: 'file' })
  expect(value.icons.ts).toEqual({ src: 'data:image/svg+xml;base64,' + Buffer.from('ts').toString('base64') })

  host.window.activeColorTheme.kind = 1
  host.listeners[1](undefined)
  expect((await read()).names['a.ts']).toBe('ts-light')
  host.chosen = 'letters'
  host.listeners[2]({ affectsConfiguration: (name: string) => name === 'workbench.iconTheme' })
  expect(await read()).toEqual({ names: { 'a.ts': 'ts', 'a.b.test.ts': 'ts' }, icons: { ts: { char: '\uE001', font: 'seti', color: '#519aba', size: '150%' } }, fonts: { seti: Buffer.from('font').toString('base64') } })
  host.chosen = null
  host.listeners[2]({ affectsConfiguration: () => true })
  changed.mockClear()
  expect(icons.get(names).names).toEqual({})
  icons.dispose()
})
