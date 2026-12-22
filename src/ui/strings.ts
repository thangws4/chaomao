import { l10n } from 'vscode'
import type { UsageStatus } from '../core/types'

export function sidebarStrings() {
  return {
    add: l10n.t('Add account'), refreshAll: l10n.t('Refresh all'), sort: l10n.t('Sort accounts'),
    manual: l10n.t('Manual'), quota: l10n.t('Closest to limit'), empty: l10n.t('No accounts yet'),
    missing: l10n.t('Not installed'), install: l10n.t('Install'), guide: l10n.t('Open guide'),
    more: l10n.t('More actions'), rename: l10n.t('Rename'), loginAgain: l10n.t('Sign in again'),
    activate: l10n.t('Activate'), revealHome: l10n.t('Open home folder'), newTab: l10n.t('Open new terminal'),
    up: l10n.t('Move up'), down: l10n.t('Move down'), terminals: l10n.t('Open terminals'),
    chat: l10n.t('Open chat'), running: l10n.t('Responding or waiting for approval'),
    open: l10n.t('Open terminal'), refresh: l10n.t('Refresh'), login: l10n.t('Sign in'),
    remove: l10n.t('Remove account'), used: l10n.t('used'), reset: l10n.t('Resets in'),
    elapsed: l10n.t('Reset due'), day: l10n.t('d'), hour: l10n.t('h'), minute: l10n.t('m'),
    credits: l10n.t('Credits'), unlimited: l10n.t('Unlimited'), updated: l10n.t('Updated'),
    // Match date and relative time formatting to the UI language.
    relativeLanguage: l10n.t('en'), noData: l10n.t('No data'),
    duration: { week: l10n.t('Week'), primary: l10n.t('Primary'), secondary: l10n.t('Secondary'),
      hours: l10n.t('hr'), minutes: l10n.t('min') },
    remaining: l10n.t('remaining'), afterChat: l10n.t('Usage limits appear when you chat with this account.'), disabled: l10n.t('Disabled'), pending: l10n.t('Not yet updated'),
    statuses: {
      ok: l10n.t('Up to date'), loading: l10n.t('Loading…'), not_signed_in: l10n.t('Not signed in'),
      token_expired: l10n.t('Token expired — open a terminal to refresh'), not_eligible: l10n.t('Not eligible'),
      cli_missing: l10n.t('CLI not found'), unavailable: l10n.t('Unavailable'), error: l10n.t('Could not refresh usage')
    } satisfies Record<UsageStatus, string>
  }
}
