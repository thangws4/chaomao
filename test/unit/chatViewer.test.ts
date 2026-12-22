import { expect, it, vi } from 'vitest'
import { Viewer } from '../../src/chat/ui/viewer'

const host = vi.hoisted(() => {
  class TabInputCustom { constructor(readonly uri: object) {} }
  return {
    TabInputCustom, ViewColumn: { One: 1 }, FileType: { File: 1 },
    FileSystemError: { FileNotFound: () => new Error('missing'), NoPermissions: () => new Error('read-only') },
    EventEmitter: class { event = () => {}; dispose() {} },
    Uri: { from: ({ scheme, path }: { scheme: string; path: string }) => ({ scheme, path }) },
    commands: { executeCommand: vi.fn<(command: string, uri: { path: string }, ...rest: unknown[]) => Promise<void>>(async () => {}) },
    window: { tabGroups: { onDidChangeTabs: vi.fn(() => ({ dispose() {} })) } },
    workspace: { registerFileSystemProvider: vi.fn(() => ({ dispose() {} })) }
  }
})
vi.mock('vscode', () => host)

it('opens a picture from memory, once per picture, and forgets it with its tab', async () => {
  const viewer = new Viewer()
  const [, files] = host.workspace.registerFileSystemProvider.mock.calls[0] as unknown as [string, { readFile(uri: object): Uint8Array }]
  const [changed] = host.window.tabGroups.onDidChangeTabs.mock.calls[0] as unknown as [(event: { closed: object[] }) => void]
  const svg = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent('<svg>é</svg>')
  await viewer.open('data:image/png;base64,iVBORw==', '../a/b: Chart.PNG')
  await viewer.open('data:image/png;base64,iVBORw==', '../a/b: Chart.PNG')
  await viewer.open(svg, '')
  const [first, again, drawing] = host.commands.executeCommand.mock.calls.map(call => call[1])
  expect(first.path).toMatch(/^\/[\da-f]{8}\/\.\. a b  Chart\.PNG$/)
  expect(again.path).toBe(first.path)
  expect(drawing.path).toMatch(/\/image\.svg$/)
  // VS Code 1.106 reads the picture with a version in the query.
  expect([...files.readFile({ ...first, query: 'version=1' })]).toEqual([0x89, 0x50, 0x4e, 0x47])
  expect(Buffer.from(files.readFile(drawing)).toString()).toBe('<svg>é</svg>')
  changed({ closed: [{ input: new host.TabInputCustom(first) }] })
  expect(() => files.readFile(first)).toThrow('missing')
  viewer.dispose()
})
