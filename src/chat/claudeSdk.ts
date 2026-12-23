import { createHash, randomUUID } from 'node:crypto'
import { mkdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { gunzip } from 'node:zlib'
import { env, l10n, ProgressLocation, Uri, window } from 'vscode'
import { LaunchError } from './agents/common'

/** The release that the bundled adapter needs. esbuild.mjs checks it against the lockfile. */
export const claudeSdkRelease = {
  version: '0.3.355',
  integrity: 'sha512-17eq37sz6AMnrKjmIcFA840LZX6lUFTYk2NGNtoKPH9zwTeKXs7GkROWNV7lpC8ipIfGERQ/ZhNA8YwKsyfyxQ=='
}
const termsUrl = 'https://code.claude.com/docs/en/legal-and-compliance'

/** The regular files of a tar archive that already passed its integrity check. */
function* entries(tar: Buffer) {
  for (let at = 0; at + 512 <= tar.length && tar[at]; ) {
    const field = (from: number, length: number) => tar.toString('utf8', at + from, at + from + length).replace(/\0.*$/s, '')
    const size = parseInt(field(124, 12), 8)
    if (field(156, 1) === '0') yield { name: field(0, 100), data: tar.subarray(at + 512, at + 512 + size) }
    at += 512 + Math.ceil(size / 512) * 512
  }
}

/** Anthropic's SDK is not part of the package. The user agrees to download it from npm once. */
export class ClaudeSdk {
  private pending?: Promise<string>

  constructor(private readonly root: string, private readonly release = claudeSdkRelease) {}

  /** The entry file of the SDK. All sessions share one question and one download. */
  load() {
    return this.pending ??= this.find().finally(() => { this.pending = undefined })
  }

  private async find() {
    const dir = join(this.root, this.release.version)
    const entry = join(dir, 'sdk.mjs')
    const installed = () => stat(entry).then(info => info.isFile(), () => false)
    if (await installed()) return entry
    if (!await this.agreed()) {
      throw new LaunchError(l10n.t('Chat with Claude needs the Claude Agent SDK. Open a new session to download it.'))
    }
    const files = await window.withProgress(
      { location: ProgressLocation.Notification, title: l10n.t('Downloading the Claude Agent SDK…') }, () => this.download())
    const temporary = join(this.root, '.' + randomUUID())
    try {
      await mkdir(temporary, { recursive: true, mode: 0o700 })
      for (const { name, data } of files) await writeFile(join(temporary, name), data)
      // Another window can finish first. Its copy passed the same check.
      await rename(temporary, dir).catch(async error => { if (!await installed()) throw error })
    } catch {
      throw new LaunchError(l10n.t('Could not save the Claude Agent SDK. Check the free disk space, then open a new session.'))
    } finally {
      await rm(temporary, { recursive: true, force: true })
    }
    return entry
  }

  private async agreed() {
    const download = l10n.t('Download'), terms = l10n.t('View terms')
    for (;;) {
      const action = await window.showInformationMessage(l10n.t('Download the Claude Agent SDK to chat with Claude?'), {
        modal: true,
        detail: l10n.t('Anthropic makes this software, and its terms apply. Chaomao downloads version {0} (about 2 MB) from registry.npmjs.org once and checks that it is the expected file. It uses the Claude Code that you installed.', this.release.version)
      }, download, terms)
      if (action !== terms) return action === download
      await env.openExternal(Uri.parse(termsUrl))
    }
  }

  private async download() {
    const { version, integrity } = this.release
    let archive: Buffer
    try {
      const response = await fetch(`https://registry.npmjs.org/@anthropic-ai/claude-agent-sdk/-/claude-agent-sdk-${version}.tgz`,
        { signal: AbortSignal.timeout(120_000) })
      if (!response.ok) throw new Error()
      archive = Buffer.from(await response.arrayBuffer())
    } catch {
      throw new LaunchError(l10n.t('Could not download the Claude Agent SDK. Check your connection, then open a new session.'))
    }
    if ('sha512-' + createHash('sha512').update(archive).digest('base64') !== integrity) {
      throw new LaunchError(l10n.t('The downloaded Claude Agent SDK is not the expected file, so it was not installed.'))
    }
    // The type declarations are not needed to run it.
    return [...entries(await promisify(gunzip)(archive))].flatMap(({ name, data }) => {
      const file = /^package\/([\w-][\w.-]*\.(?:mjs|js|json|md))$/.exec(name)?.[1]
      return file ? [{ name: file, data }] : []
    })
  }
}
