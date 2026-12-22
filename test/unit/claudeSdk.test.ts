import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { LaunchError } from '../../src/chat/agents'
import { ClaudeSdk } from '../../src/chat/claudeSdk'
import { home } from './helpers'

const host = vi.hoisted(() => ({
  l10n: { t: (s: string) => s }, ProgressLocation: { Notification: 15 }, Uri: { parse: (s: string) => s },
  env: { openExternal: vi.fn(async () => true) },
  window: {
    showInformationMessage: vi.fn<(...args: unknown[]) => Promise<string | undefined>>(),
    withProgress: (_: unknown, run: () => unknown) => run()
  }
}))
vi.mock('vscode', () => host)

// A real archive with the layout that npm uses.
const source = join(home, 'sdk-source')
mkdirSync(join(source, 'package/nested'), { recursive: true })
const content = 'export const query = 1\n' + '// padding\n'.repeat(200)
for (const [name, text] of [['sdk.mjs', content], ['core-a1.mjs', ''], ['LICENSE.md', 'terms'], ['sdk.d.ts', 'types'], ['nested/x.mjs', 'no']]) {
  writeFileSync(join(source, 'package', name), text)
}
execFileSync('tar', ['-czf', 'sdk.tgz', '--format=ustar', 'package'], { cwd: source })
const archive = readFileSync(join(source, 'sdk.tgz'))
const release = { version: '1.2.3', integrity: 'sha512-' + createHash('sha512').update(archive).digest('base64') }

const request = vi.fn<typeof fetch>()
let root: string, count = 0
beforeEach(() => {
  root = join(home, 'sdk-' + count++)
  vi.stubGlobal('fetch', request)
  request.mockImplementation(async () => new Response(archive))
  host.window.showInformationMessage.mockResolvedValue('Download')
})
afterEach(() => { vi.unstubAllGlobals(); vi.resetAllMocks() })

it('downloads the SDK once after the user agrees, for all sessions and windows', async () => {
  const sdk = new ClaudeSdk(root, release)
  const [first, second] = await Promise.all([sdk.load(), sdk.load()])
  expect(first).toBe(join(root, '1.2.3', 'sdk.mjs'))
  expect(second).toBe(first)
  expect(readFileSync(first, 'utf8')).toBe(content)
  expect(readdirSync(join(root, '1.2.3')).sort()).toEqual(['LICENSE.md', 'core-a1.mjs', 'sdk.mjs'])
  expect(host.window.showInformationMessage).toHaveBeenCalledOnce()
  expect(request).toHaveBeenCalledOnce()
  expect(request.mock.calls[0][0]).toBe('https://registry.npmjs.org/@anthropic-ai/claude-agent-sdk/-/claude-agent-sdk-1.2.3.tgz')
  expect(await new ClaudeSdk(root, release).load()).toBe(first)
  expect(host.window.showInformationMessage).toHaveBeenCalledOnce()
})

it('keeps one complete copy when two windows download it at the same time', async () => {
  const paths = await Promise.all([new ClaudeSdk(root, release).load(), new ClaudeSdk(root, release).load()])
  expect(new Set(paths).size).toBe(1)
  expect(readFileSync(paths[0], 'utf8')).toBe(content)
  expect(readdirSync(root)).toEqual(['1.2.3'])
})

it('downloads nothing until the user agrees, and asks again next time', async () => {
  const sdk = new ClaudeSdk(root, release)
  host.window.showInformationMessage.mockResolvedValueOnce('View terms').mockResolvedValueOnce(undefined)
  await expect(sdk.load()).rejects.toBeInstanceOf(LaunchError)
  expect(host.env.openExternal).toHaveBeenCalledExactlyOnceWith('https://code.claude.com/docs/en/legal-and-compliance')
  expect(request).not.toHaveBeenCalled()
  expect(existsSync(root)).toBe(false)
  await sdk.load()
  expect(host.window.showInformationMessage).toHaveBeenCalledTimes(3)
})

it.each([
  ['a changed file', async () => new Response(Buffer.concat([archive, Buffer.from('x')])), 'not the expected file'],
  ['a server error', async () => new Response('no', { status: 503 }), 'Could not download'],
  ['no connection', async () => { throw new TypeError('fetch failed') }, 'Could not download']
])('installs nothing after %s, and can try again', async (_, answer, message) => {
  const sdk = new ClaudeSdk(root, release)
  request.mockImplementationOnce(answer)
  await expect(sdk.load()).rejects.toThrow(message)
  expect(existsSync(root)).toBe(false)
  expect(existsSync(await sdk.load())).toBe(true)
})
