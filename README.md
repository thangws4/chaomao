# Chaomao

**One chat, all your coding agents.** Chaomao puts Claude Code, Codex and Antigravity side by side in VS Code. See how much of each account is left, chat with any of them, and switch accounts without leaving the conversation.

Chaomao runs the official command-line tools that you install and sign in to yourself. It is named after the *chào mào*, the red-whiskered bulbul.

![Accounts with their usage limits in the sidebar](docs/screenshots/accounts.png)

![Comment on a plan before you accept it](docs/screenshots/plan.png)

| Approve a command | Read the result |
|---|---|
| ![Permission card with the full command](docs/screenshots/permission.png) | ![A finished response in Agent Chat](docs/screenshots/response.png) |

## Features

- **Usage at a glance.** The sidebar shows the 5-hour and weekly limits of your accounts, and when they reset. The status bar shows the limit that is closest to running out.
- **Several accounts per tool.** Keep work and personal accounts apart. Each one has its own home folder and sign-in.
- **Switch accounts in the same tab.** Your history and draft stay. You choose what the next account gets to read.
- **Subagents on other accounts.** The main agent can hand tasks to another account, model or effort level. Follow them all in the **Agent map**.
- **Plan review.** Claude's plans open in an editor tab. Select text to comment, then accept the plan or send your comments back.
- **Edit before you approve.** Open a proposed change as a diff, change it or take back single parts, and then allow your version.
- **From the editor to the chat.** Send a problem, a failed test, a notebook cell or merge conflicts to the agent.
- **Same view as your editor.** Claude works with your unsaved changes and hears about new errors after an edit. Claude and Codex can read the last commands of your terminals when they need them.
- **See every change.** Steps show a diff for each changed file, also when the agent used a shell command in a Git repository. The **Chaomao** section of the Explorer lists the changes of the open conversations by request, with the reason that the agent gave. Open one and go through the rest with **←** and **→** at the top of the diff. A change leaves the list when you commit it.
- **See who is working.** In the **Chaomao** section of the Explorer, one bird flies for each running agent, in the color of its provider.
- **Clear approvals.** Permission cards show the full command or change before it runs.
- **Plugins.** Find, install, update and turn off plugins for each account.
- **Everyday tools.** Attach files from your computer or with `@`, let Claude use your Chrome, paste images, queue up to 20 messages or steer the agent, bookmark responses, open diffs, render Mermaid diagrams and math, and rename, group, archive or search past sessions.

The chat follows your VS Code theme, including high contrast, and works with the keyboard.

## Get started

1. Install at least one command-line tool: [Claude Code](https://code.claude.com/docs/en/setup) 2.1.327 or later, [Codex](https://developers.openai.com/codex/cli/), or [Antigravity](https://antigravity.google/docs/cli/). It must be in the `PATH` that VS Code uses.
2. Install Chaomao, then open a folder that you trust. Chat and terminals are off in Restricted Mode.
3. Select the bird icon in the Activity Bar, then **+**. Choose **System default** to use the account you are already signed in to, or add a separate account and sign in from the terminal that opens.
4. Select the account name to start chatting. **Agent Chat** opens in the Secondary Side Bar (**Ctrl+Alt+B**).
5. For Claude, agree to download Anthropic's Claude Agent SDK the first time. Chaomao gets it from npm once (about 2 MB) and checks the file. Codex and Antigravity do not need it.

Requires VS Code 1.106 or later. Chaomao is developed and tested on Linux x64. Windows, macOS, Remote SSH, WSL and Dev Containers have not been tested with real accounts yet. In a remote window, install the command-line tools on the remote machine.

## Using the chat

| Action | How |
|---|---|
| Open chat with an account | Select its name in the sidebar, or press **Ctrl+Esc** (**Cmd+Esc** on macOS) |
| Open the original CLI | Select ▶ next to the account |
| Attach the selected lines to the message | **Alt+K** |
| Change an edit before you allow it | **Edit in the editor** on the permission card |
| Let an agent fix a problem | Light bulb menu → **Fix with…** |
| Move the chat to an editor tab or a window | **⋯ → Open Chat in Editor Tab** or **Open Chat in New Window** |
| Write a long message, or dictate it (needs VS Code Speech) | **+ → Write in an editor** or **Dictate** |
| Continue a Claude cloud session in the terminal | **⋯ → Continue a cloud session…** |
| Send, or start a new line | **Enter**, **Shift+Enter** |
| Send into the current response (Claude and Codex) | **Alt+Enter** |
| Use the message that Claude suggests | **Tab** in the empty message box |
| Go back to an earlier message: fork the conversation, or rewind the code (Claude) | **↶** under the message |
| Change the permission mode | **Shift+Tab** in the message box |
| See all commands | Type `/` |

Chat commands: `/help`, `/model`, `/mode`, `/sessions`, `/plugins`, `/new` and `/agent`. Commands from the CLI itself appear below them when the session offers any.

### Switch accounts

Select the account name at the top of the chat, or type `/agent`. When an account reaches its limit, you can also choose **Switch account** next to the error, or **Continue then** to go on after the reset. Chaomao never switches accounts or resends a failed message on its own.

The new account starts a fresh session in the same folder. It does not receive your history. Use **⋯ → Choose context to carry over** to pick what it should know.

### Subagents

Open **Subagents** to see the agents that work for the current conversation, with their model, account and progress.

- Read-only tasks on a Codex account start at once, up to four at a time. They use the quota of that account.
- Tasks that can edit files wait until you select **Run**. Only one of them runs at a time.
- To choose an account, the main agent gets your account names, their usage, the available models, and the Codex home folders. It never gets sign-in details.
- **Send results back to the main agent** is off by default. When it is on, results go to the provider of the main agent, for at most five automatic turns after each of your messages.

### Permission modes

| CLI | Modes |
|---|---|
| Claude Code | **Auto** when available, **Manual**, **Plan**, **Accept edits** |
| Codex | **Auto** when available, **Read-only**, **Workspace access** |
| Antigravity | **Manual**, **Plan**, **Accept edits** |

> **New Claude and Codex conversations start in Auto when the CLI offers it.** A conversation that you open again stays in Auto if it was in Auto. In Auto, the CLI can approve actions by its own rules. Choose another mode next to the message box if you want to confirm each action.

There is no mode that skips all permissions. The CLI runs commands and edits files with your user rights, and VS Code cannot undo all of those changes.

### Plugins

Choose **⋯ → Manage plugins**. A plugin can run code on your computer, so install only plugins that you trust. Select **Restart** afterwards to use the changes in the open conversation.

## Your data

- **Chaomao has no server and collects no telemetry.** Your messages go to the provider of the account you use, through its CLI.
- **Sign-in stays with the CLI.** Chaomao does not read or store your tokens. It asks the CLI who is signed in, and reads the account email from the CLI's configuration to show it.
- **Usage limits come from the command-line tools.** Codex and Antigravity are asked in the background. Claude Code reports its limits while you chat, so they can be older; the sidebar shows when they were last updated.
- **Downloads:** Chaomao itself connects only to `registry.npmjs.org`, once, for the Claude Agent SDK, and only after you agree.
- **Stored in VS Code:** account names, folders, plan, cached usage, open tabs, task names, session IDs, and the groups and marks of your sessions. Bookmarks store only a hash of the response. Conversations are not copied; the CLI keeps its own history.
- **Terminal output** of commands in the project stays in memory, at most 20 commands. It goes to a provider only when an agent asks for it. Likely secrets are hidden, but some can be missed.
- **Removing an account** from the list keeps its home folder unless you choose to delete it. Deleting it can permanently remove its sign-in and history.

## Notes for each CLI

**Claude Code.** Separate accounts share your settings, `CLAUDE.md`, agents, commands, skills and plugins through links, so a change in one place can affect all of them. Turn this off with `agentAccounts.claude.shareConfig`.

**Codex.** Usage limits need a ChatGPT account. Separate accounts get a copy of `~/.codex/config.toml`. The copy can replace changes that you made there.

**Antigravity.** Chat works with **System default** only. Usage limits need `agy` 1.5.22 or later, and are not available with a Gemini API key.

### Separate Antigravity accounts (experimental)

This is off by default and does not work on Windows. A second sign-in could replace the one in your system keyring, so test it before you turn it on:

1. On Linux, install Bash, `jq`, `dbus-run-session`, `gnome-keyring-daemon` and `busctl`. Have a test account ready that is not your default one.
2. Run `bash scripts/verify-agy-isolation.sh` from the extension folder. It signs in twice with a temporary home folder and does not use your real one. Do not share the sign-in links or codes that it shows.
3. Both runs must pass. Check that your default account is still signed in and unchanged.
4. Only then turn on `agentAccounts.antigravity.isolatedAccounts`.

Commands that `agy` starts then also use the separate home folder. `agentAccounts.antigravity.linkHomeEntries` shares your Git configuration with it. Adding `.ssh` gives those commands access to your whole SSH folder.

## Settings

All settings start with `agentAccounts.`, the earlier name of this extension.

| Setting | Default | What it does |
|---|---|---|
| `defaultOpenMode` | `chat` | Open `chat` or `terminal` when you select an account name or press Ctrl/Cmd+Esc |
| `chat.enterToSend` | `true` | Send with Enter. When off, use Ctrl/Cmd+Enter |
| `chat.attachOpenFile` | `false` | Name the open file and the selected lines in your message. The agent gets the path, not the content |
| `chat.showFixActions` | `true` | Show **Fix with…** in the light bulb menu |
| `chat.autosave` | `true` | Save a file with unsaved changes before Claude reads or changes it |
| `chat.reportProblems` | `true` | Tell Claude about new errors and warnings after it changes a file |
| `chat.readTerminals` | `true` | Let agents read the last commands of your VS Code terminals in the project |
| `chat.notifications` | `true` | Tell you when an agent needs an answer or finishes while the chat is hidden |
| `chat.logTraffic` | `false` | Log the names of chat operations, without content |
| `usage.refreshIntervalMinutes` | `10` | Minutes between usage updates while the window has focus. The minimum is 3 |
| `codex.usagePolling`, `antigravity.usagePolling` | `true` | Update usage in the background |
| `claude.shareConfig` | `true` | Share your Claude Code configuration with separate accounts |
| `codex.useDaemon` | `false` | Let separate Codex accounts use the shared daemon |
| `terminal.reuseExisting` | `true` | Go to the open terminal of an account instead of starting another |
| `homeRoot` | `~/.agent-accounts` | Folder for the home folders of separate accounts |
| `antigravity.isolatedAccounts` | `false` | Allow separate Antigravity accounts. Read the section above first |
| `antigravity.linkHomeEntries` | `.gitconfig`, `.config/git` | Files that separate Antigravity accounts share with your home folder |

## Troubleshooting

- **CLI not found:** check that the command works in a new terminal, then restart VS Code so that it picks up the new `PATH`.
- **No limits for a Claude account:** they appear after the first message that you send with it.
- **Token expired:** open a terminal for the account so that the CLI can renew its sign-in, then select **Refresh**.
- **The Claude Agent SDK does not download:** check that VS Code can reach `registry.npmjs.org`, then open a new session.
- **No earlier sessions:** the CLI lists sessions by folder. Open the same folder that you used before.
- **Commands fail on Windows with `%` or `!`:** use PowerShell instead of cmd.

## Legal

Chaomao is an independent project. It is not made, endorsed or supported by Anthropic, OpenAI or Google. Claude, Codex and Antigravity are names of their owners' products. You need your own account for each service, and its terms apply to how you use it.

The MIT license covers Chaomao's own code. The package also contains third-party open-source software, listed in `ThirdPartyNotices.txt`. The Claude Agent SDK is not part of the package. It is © Anthropic PBC, and [Anthropic's terms](https://code.claude.com/docs/en/legal-and-compliance) apply to it.
