import { readFile } from 'node:fs/promises'
import { dirname, extname, join } from 'node:path'
import { ColorThemeKind, extensions, window, workspace, type Disposable } from 'vscode'

/** A picture, or a character of a font. */
export type FileIcon = { src: string } | { char: string; font: string; color?: string; size?: string }
export interface FileIcons {
  /** The icon of each file name, by its ID in `icons`. */
  names: Record<string, string>
  icons: Record<string, FileIcon>
  /** Font files in Base64. */
  fonts: Record<string, string>
}
type Names = Record<string, string>
interface Associations { file?: string; fileNames?: Names; fileExtensions?: Names; languageIds?: Names }
interface Theme extends Associations {
  light?: Associations; highContrast?: Associations
  iconDefinitions: Record<string, { iconPath?: string; fontCharacter?: string; fontColor?: string; fontSize?: string; fontId?: string }>
  fonts?: { id: string; size?: string; src: { path: string }[] }[]
}
interface Language { id: string; extensions?: string[]; filenames?: string[] }
interface Loaded { folder: string; theme: Theme; names: Names; extensions: Names; languages: Names; file?: string }

const types: Record<string, string> = { '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' }
const list = <T>(value: unknown) => Array.isArray(value) ? value as T[] : []

/** The parts of a name after each dot, the longest first, as VS Code matches them: `a.test.ts` gives `test.ts` and `ts`. */
const endings = (name: string) => name.split('.').slice(1).map((_, i, all) => all.slice(i).join('.'))

/** Reads the icons of the file icon theme that the user chose, because VS Code does not offer them to a webview. */
export class IconTheme implements Disposable {
  private loading?: Promise<Loaded | undefined>
  private value: FileIcons = { names: {}, icons: {}, fonts: {} }
  private asked = new Set<string>()
  private readonly listeners: Disposable[]

  constructor(private readonly changed: () => void) {
    const reset = () => {
      this.loading = undefined
      this.value = { names: {}, icons: {}, fonts: {} }
      this.asked = new Set()
      this.changed()
    }
    this.listeners = [extensions.onDidChange(reset), window.onDidChangeActiveColorTheme(reset),
      workspace.onDidChangeConfiguration(event => { if (event.affectsConfiguration('workbench.iconTheme')) reset() })]
  }

  /** Gives what is known now. `changed` runs when more icons are ready. */
  get(names: string[]): FileIcons {
    const missing = [...new Set(names)].filter(name => !this.asked.has(name))
    for (const name of missing) this.asked.add(name)
    const { value } = this
    if (missing.length) void this.add(value, missing).then(added => { if (added && value === this.value) this.changed() }, () => {})
    return value
  }

  private async add(value: FileIcons, names: string[]) {
    const loaded = await (this.loading ??= this.load().catch(() => undefined))
    if (!loaded) return false
    for (const name of names) {
      const id = find(loaded, name.toLowerCase())
      if (id && (value.icons[id] ??= await this.icon(value, loaded, id).catch(() => undefined) as FileIcon)) value.names[name] = id
    }
    return true
  }

  private async icon({ fonts }: FileIcons, { theme, folder }: Loaded, id: string): Promise<FileIcon | undefined> {
    const { iconPath, fontCharacter, fontColor, fontSize, fontId } = theme.iconDefinitions[id] ?? {}
    if (iconPath) {
      const type = types[extname(iconPath).toLowerCase()], data = type && await readFile(join(folder, iconPath))
      return data && data.length <= 200_000 ? { src: `data:${type};base64,${data.toString('base64')}` } : undefined
    }
    const font = fontId ? theme.fonts?.find(f => f.id === fontId) : theme.fonts?.[0]
    if (!fontCharacter || !font) return
    fonts[font.id] ??= (await readFile(join(folder, font.src[0].path))).toString('base64')
    const code = /^\\([0-9a-f]{1,6})$/i.exec(fontCharacter)?.[1]
    return { char: code ? String.fromCodePoint(parseInt(code, 16)) : fontCharacter, font: font.id, color: fontColor, size: fontSize ?? font.size }
  }

  private async load(): Promise<Loaded | undefined> {
    const chosen = workspace.getConfiguration('workbench').get<string | null>('iconTheme')
    for (const { extensionUri, packageJSON } of chosen ? extensions.all : []) {
      const found = list<{ id: string; path: string }>(packageJSON?.contributes?.iconThemes).find(t => t.id === chosen)
      if (!found) continue
      const path = join(extensionUri.fsPath, found.path)
      const theme = JSON.parse(await readFile(path, 'utf8')) as Theme
      const { kind } = window.activeColorTheme
      const own = kind === ColorThemeKind.Light ? theme.light : kind === ColorThemeKind.Dark ? undefined : theme.highContrast
      const merge = (key: 'fileNames' | 'fileExtensions' | 'languageIds') => ({ ...theme[key], ...own?.[key] })
      const names = merge('fileNames'), endings = merge('fileExtensions'), ids = merge('languageIds'), languages: Names = {}
      // A theme can name a language instead of its files.
      for (const { packageJSON: other } of extensions.all) {
        for (const { id, extensions = [], filenames = [] } of list<Language>(other?.contributes?.languages)) {
          if (!ids[id]) continue
          for (const name of filenames) languages[name.toLowerCase()] ??= ids[id]
          for (const ending of extensions) languages[ending.toLowerCase()] ??= ids[id]
        }
      }
      return { folder: dirname(path), theme, languages, file: own?.file ?? theme.file,
        names: lower(names), extensions: lower(endings) }
    }
  }

  dispose() { for (const listener of this.listeners) listener.dispose() }
}

const lower = (names: Names) => Object.fromEntries(Object.entries(names).map(([name, id]) => [name.toLowerCase(), id]))

// shortcut: `files.associations` of the user and file names with a folder are ignored, add them if an icon differs from the Explorer
function find({ names, extensions, languages, file }: Loaded, name: string) {
  const parts = endings(name)
  const first = (ids: Names, keys: string[]) => keys.map(key => Object.hasOwn(ids, key) ? ids[key] : undefined).find(Boolean)
  return first(names, [name]) ?? first(extensions, parts) ?? first(languages, [name, ...parts.map(part => '.' + part)]) ?? file
}
