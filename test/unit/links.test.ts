import { mkdtemp, realpath, rm, symlink, writeFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { expect, it, vi } from 'vitest'
import { fileLinks } from '../../src/core/links'
import { outsidePath, resolveLink } from '../../src/core/safePath'
it('liên kết dùng offset UTF-16, hỗ trợ Windows và tách dấu câu', () => {
  const text = '🌍 (src/đọc.ts:12:4) C:\\src\\run.ts:7, /tmp/b:2'
  const found = fileLinks(text)
  expect(found.map(m => text.slice(m.start, m.end))).toEqual(['src/đọc.ts:12:4', 'C:\\src\\run.ts:7', '/tmp/b:2'])
  expect(found.map(m => [m.line, m.column])).toEqual([[12,4], [7,1], [2,1]])
  expect(fileLinks('a.ts:0 b:1:0 https://example.test:8080')).toEqual([])
  expect(fileLinks('"src/my file.ts":2:9')[0]).toMatchObject({ path: 'src/my file.ts', line: 2, column: 9 })
})

it('kiểm tra cả đường dẫn chuẩn và đích symlink, không chấp nhận tiền tố trùng', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 't3-links-')))
  try {
    const cwd = join(root, 'work'), other = join(root, 'work2')
    for (const dir of [cwd, other]) {
      await mkdir(dir)
      await writeFile(join(dir, 'x'), 'ok')
    }
    expect(await resolveLink('x:3:2', cwd, [])).toEqual({ path: join(cwd, 'x'), line: 2, column: 1 })
    expect(await resolveLink('../work2/x:1', cwd, [])).toBeUndefined()
    expect(await resolveLink(join(other, 'x:1'), cwd, [other])).toMatchObject({ line: 0 })
    await symlink(other, join(cwd, 'out'), 'junction')
    expect(await resolveLink('out/x:1', cwd, [])).toBeUndefined()
    // A complete path can lead out of the folder, but then says so, with the real place.
    expect(await resolveLink(join(other, 'x:3'), cwd, [])).toEqual({ path: join(other, 'x'), line: 2, column: 0, outside: true })
    expect(await resolveLink(join(cwd, 'out', 'x:1'), cwd, [])).toMatchObject({ path: join(other, 'x'), outside: true })
    expect(await resolveLink(join(cwd, 'x:1'), cwd, [])).not.toHaveProperty('outside')
    for (const path of [other, join(other, 'missing'), 'x', '../work2/x', '/' + join(other, 'x'), '\\\\server\\share\\x', join(other, 'x') + '\n', '']) {
      expect(await outsidePath(path)).toBeUndefined()
    }
    vi.stubEnv(process.platform === 'win32' ? 'USERPROFILE' : 'HOME', root)
    expect(await outsidePath('~/work2/x')).toBe(join(other, 'x'))
  } finally { vi.unstubAllEnvs(); await rm(root, { recursive: true, force: true }) }
})
