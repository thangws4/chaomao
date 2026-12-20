import { quoteArgv, shellKind } from '../core/terminalManager'
import type { Shell } from './ptyHost'

// Pass the launcher as an argument, never as a line for readline to echo
// or save. A blank read synchronizes POSIX startup with the first resize.
export function launcher(profile: Shell, argv: string[]): Shell | undefined {
  const kind = shellKind(profile.file)
  // node-pty escapes argv for the CRT, which corrupts nested cmd /K quotes.
  if (kind === 'cmd') return undefined
  const cli = quoteArgv(argv, kind)
  const args = [...profile.args]
  const marker = "printf '\\033]633;D;%d\\007' "
  switch (kind) {
    case 'posix': {
      if (!args.includes('-i')) args.push('-i')
      const shell = quoteArgv([profile.file, ...args], kind)
      // A raw-mode CLI killed by SIGINT may leave the shell without echo,
      // mouse input or the normal screen. Restore the actual initial tty flags.
      const reset = "printf '\\033[?47;1;1000;1004;1006;2004l\\033[?25h\\033[0m'"
      args.push('-c', `read -r _aa_ready; _aa_tty=$(stty -g 2>/dev/null); trap ':' INT; ${cli}; ` +
        `_aa_exit=$?; if [ -n "$_aa_tty" ]; then stty "$_aa_tty"; fi; ${reset}; ${marker}$_aa_exit; exec ${shell}`)
      break
    }
    // SIGINT cancels the current fish command, including any trailing printf.
    case 'fish': args.push('-C', cli, '-C', marker + '$status'); break
    case 'powershell': args.push('-NoExit', '-Command', cli + '; [Console]::Write([char]27 + "]633;D;" + $LASTEXITCODE + [char]7)'); break
  }
  return { file: profile.file, args }
}
