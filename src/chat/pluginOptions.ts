import { l10n, window } from 'vscode'
import { display } from './patch'
import { PluginError, type DeclaredCommand, type PluginOptions } from './plugins'

interface Option { key: string; title: string; description?: string; secret: boolean; set: boolean; required: boolean; value: string; choices?: string[] }

function read(value: unknown): Option[] {
  const { schema, inputs, choices, configured } = value as {
    schema?: Record<string, { title?: string; description?: string; sensitive?: boolean; required?: boolean }>
    inputs?: Record<string, string>; choices?: Record<string, string[]>; configured?: string[]
  }
  return Object.entries(schema ?? {}).map(([key, option]) => ({
    key, title: display(option.title ?? key), description: option.description && display(option.description), secret: option.sensitive === true,
    required: option.required === true, set: !!configured?.includes(key), value: String(inputs?.[key] ?? ''), choices: choices?.[key]
  }))
}

/** Uses VS Code's own inputs, so that a secret never reaches the webview. */
export async function configurePlugin(id: string, plugin: PluginOptions) {
  const title = l10n.t('Options for {0}', id)
  let saved = false
  for (;;) {
    const options = read(await window.withProgress({ location: { viewId: 'agentAccounts.chatView' } }, () => plugin.read()))
    const picked = await window.showQuickPick(options.map(option => ({
      label: option.title, option, detail: option.description,
      description: option.secret ? option.set ? l10n.t('Set') : option.required ? l10n.t('Required') : l10n.t('Not set') :
        option.value || (option.required ? l10n.t('Required') : l10n.t('Not set'))
    })), { title, placeHolder: l10n.t('Choose an option to change. Press Esc when you are done.') })
    if (!picked) return saved
    const { key, secret, value, choices } = picked.option
    let error: string | undefined
    let typed = secret ? '' : value
    do {
      const next: string | undefined = choices?.length ? await window.showQuickPick(choices, { title: picked.label, placeHolder: error ?? value }) :
        await window.showInputBox({ title: picked.label, prompt: error ?? picked.detail, value: typed, password: secret, ignoreFocusOut: true })
      if (next === undefined) break
      typed = next
      error = undefined
      try {
        await plugin.save({ [key]: next })
        saved = true
      } catch (failed) {
        error = failed instanceof PluginError ? failed.message : l10n.t('The CLI could not finish this.')
      }
    } while (error)
  }
}

export async function allowCommand(id: string, { command, url }: DeclaredCommand) {
  const run = l10n.t('Run Command')
  return await window.showWarningMessage(l10n.t('Run a command from the marketplace?'), { modal: true,
    detail: l10n.t('To get {0}, the marketplace runs this command on your computer. Continue only if you trust it.', id) + '\n\n' + command + (url ? '\n\n' + url : '') },
  run) === run
}
