<div align="center">

<img src="media/icon.png" width="96" alt="Chaomao logo">

# Chaomao

**One chat, all your coding agents.**

Claude Code, Codex and Antigravity side by side in VS Code.<br>
See how much of each account is left, chat with any of them, and switch accounts without leaving the conversation.

[![Version](https://img.shields.io/github/package-json/v/thangws4/chaomao?label=version&color=blue)](CHANGELOG.md)
[![Marketplace](https://img.shields.io/badge/Marketplace-Install-007ACC)](https://marketplace.visualstudio.com/items?itemName=dtcode-dev.chaomao)
[![VS Code](https://img.shields.io/badge/VS%20Code-1.106%2B-007ACC)](https://code.visualstudio.com)
[![CI](https://img.shields.io/github/actions/workflow/status/thangws4/chaomao/cli.yml?branch=main&label=CI)](https://github.com/thangws4/chaomao/actions/workflows/cli.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)

[Quick start](#quick-start) · [Supported tools](#supported-tools) · [Using the chat](#using-the-chat) · [Settings](#settings) · [Troubleshooting](#troubleshooting) · [Privacy](#privacy)

</div>

![Comment on a plan before you accept it](docs/screenshots/plan.png)

Chaomao runs the official command-line tools that you install and sign in to yourself. It is named after the *chào mào*, the red-whiskered bulbul.

## Highlights

| | |
|---|---|
| **Usage at a glance** | 5-hour and weekly limits of every account, with their reset times. The status bar shows the limit that is closest to running out |
| **Several accounts per tool** | Keep work and personal accounts apart, each with its own home folder and sign-in. Switch in the same conversation: your history and draft stay |
| **Subagents on other accounts** | The main agent can hand tasks to another account, model or effort level. Follow them all in the **Agent map** |
| **You approve the changes** | Permission cards show the full command or change. Open an edit as a diff, change it, and allow your version |
| **Plan review** | Claude's plans open in an editor tab. Select text to comment, then accept the plan or send your comments back |
| **Same view as your editor** | Claude works with your unsaved changes and hears about new errors after an edit |
| **Every change in one place** | Diffs in the chat, and a list by request in the Explorer, also for files changed by a shell command in a Git repository |

| Limits of every account | Approve a command | Read the result |
|:---:|:---:|:---:|
| <img src="docs/screenshots/accounts.png" width="230" alt="Accounts with their usage limits in the sidebar"> | <img src="docs/screenshots/permission.png" width="330" alt="Permission card with the full command"> | <img src="docs/screenshots/response.png" width="330" alt="A finished response in Agent Chat"> |

## Quick start

1. **Install a command-line tool**: [Claude Code](https://code.claude.com/docs/en/setup), [Codex](https://developers.openai.com/codex/cli/) or [Antigravity](https://antigravity.google/docs/cli/). It must be in the `PATH` that VS Code uses.
2. **Install Chaomao** from the [Marketplace](https://marketplace.visualstudio.com/items?itemName=dtcode-dev.chaomao), or run:
   ```sh
   code --install-extension dtcode-dev.chaomao
   ```
3. **Add an account.** Open a folder that you trust, select the bird icon in the Activity Bar, then **+**. Choose **System default** to use the account you are already signed in to, or add a separate account and sign in from the terminal that opens.
4. **Start chatting.** Select the account name. **Agent Chat** opens in the Secondary Side Bar (**Ctrl+Alt+B**).

> **Claude needs one more download.** The first time, Chaomao asks to get Anthropic's Claude Agent SDK from npm (about 2 MB) and checks the file. Codex and Antigravity do not need it.

---

## Contents

- [Requirements](#requirements)
- [Supported tools](#supported-tools)
- [Using the chat](#using-the-chat)
- [Accounts](#accounts)
- [Subagents](#subagents)
- [Permission modes](#permission-modes)
- [Plugins](#plugins)
- [Settings](#settings)
- [Troubleshooting](#troubleshooting)
- [Privacy](#privacy)
- [Contributing](#contributing)
- [Legal](#legal)

## Requirements

| | |
|---|---|
| VS Code | 1.106 or later |
| At least one CLI | Claude Code 2.1.327 or later, Codex, or Antigravity |
| Workspace | A trusted folder. Chat and terminals are off in Restricted Mode |

Chaomao is developed and tested on Linux x64. Windows, macOS, Remote SSH, WSL and Dev Containers have not been tested with real accounts yet. In a remote window, install the command-line tools on the remote machine.

## Supported tools

| | Claude Code | Codex | Antigravity |
|---|:---:|:---:|:---:|
| Chat, history and permissions | ✓ | ✓ | ✓ |
| Separate accounts | ✓ | ✓ | [Experimental](#separate-antigravity-accounts-experimental), terminal only |
| Usage limits | While you chat | In the background | In the background |
| Hand tasks to other accounts | ✓ | ✓ | – |
| Send into the current response | ✓ | ✓ | – |
| Read your VS Code terminals when needed | ✓ | ✓ | – |
| See unsaved changes and new errors | ✓ | – | – |
| Comment on plans in the editor | ✓ | – | – |
| Rewind the code | ✓ | – | – |

- **Claude Code.** Separate accounts share your settings, `CLAUDE.md`, agents, commands, skills and plugins through links, so a change in one place can affect all of them. Turn this off with `agentAccounts.claude.shareConfig`.
- **Codex.** Usage limits need a ChatGPT account. Separate accounts get a copy of `~/.codex/config.toml`. The copy can replace changes that you made there.
- **Antigravity.** Chat works with **System default** only. Usage limits need `agy` 1.5.22 or later, and are not available with a Gemini API key.

## Using the chat

The chat follows your VS Code theme, including high contrast, and works with the keyboard. It renders Mermaid diagrams and math, and you can bookmark responses.

### Write and send

| Action | How |
|---|---|
| Send, or start a new line | **Enter**, **Shift+Enter** |
| Send into the current response (Claude and Codex) | **Alt+Enter** |
| Use the message that Claude suggests | **Tab** in the empty message box |
| Attach files | **+**, or type `@`. You can also paste images |
| Write a long message, or dictate it (needs VS Code Speech) | **+ → Write in an editor** or **Dictate** |
| Let Claude use your Chrome | **+ → Browse the web** |
| Change the permission mode | **Shift+Tab** in the message box |
| See all commands | Type `/` |

While an agent works, up to 20 messages can wait in the queue.

Chat commands: `/help`, `/model`, `/mode`, `/sessions`, `/plugins`, `/new` and `/agent`. Commands from the CLI itself appear below them when the session offers any.

### Sessions

| Action | How |
|---|---|
| Open chat with an account | Select its name in the sidebar, or press **Ctrl+Esc** (**Cmd+Esc** on macOS) |
| Change to another open session, or close it | Select the name of the conversation at the top of the chat |
| Find, rename, group, archive or delete past sessions | The clock icon at the top of the chat |
| Go back to an earlier message: fork the conversation, or rewind the code (Claude) | **↶** under the message |
| Move the chat to an editor tab or a window | **⋯ → Open Chat in Editor Tab** or **Open Chat in New Window** |
| Open the original CLI | Select ▶ next to the account |
| Continue a Claude cloud session in the terminal | **⋯ → Continue a cloud session…** |

### From the editor

| Action | How |
|---|---|
| Attach the selected lines to the message | **Alt+K** |
| Let an agent fix a problem | Light bulb menu → **Fix with…** |
| Let an agent fix a failed test | **Fix Failing Test with an Agent** on the message of the test |
| Change an edit before you allow it | **Edit in the editor** on the permission card |

You can also send a notebook cell or merge conflicts to the agent.

### Review changes

Steps show a diff for each changed file. The **Chaomao** section of the Explorer lists the changes of the open conversations by request, with the reason that the agent gave. Open one and go through the rest with **←** and **→** at the top of the diff. A change leaves the list when you commit it.

In the same section, one bird flies for each running agent, in the color of its provider.

## Accounts

### Switch accounts

Select the logo next to the name of the conversation, choose **⋯ → Switch account**, or type `/agent`. When an account reaches its limit, you can also choose **Switch account** next to the error, or **Continue then** to go on after the reset. Chaomao never switches accounts or resends a failed message on its own.

The new account starts a fresh session in the same folder. It does not receive your history. Use **⋯ → Choose context to carry over** to pick what it should know.

### Separate Antigravity accounts (experimental)

<details>
<summary>Off by default, and not available on Windows. Test it before you turn it on.</summary>

A second sign-in could replace the one in your system keyring, so test it before you turn it on:

1. On Linux, install Bash, `jq`, `dbus-run-session`, `gnome-keyring-daemon` and `busctl`. Have a test account ready that is not your default one.
2. Run `bash scripts/verify-agy-isolation.sh` from the extension folder. It signs in twice with a temporary home folder and does not use your real one. Do not share the sign-in links or codes that it shows.
3. Both runs must pass. Check that your default account is still signed in and unchanged.
4. Only then turn on `agentAccounts.antigravity.isolatedAccounts`.

Commands that `agy` starts then also use the separate home folder. `agentAccounts.antigravity.linkHomeEntries` shares your Git configuration with it. Adding `.ssh` gives those commands access to your whole SSH folder.

</details>

## Subagents

Choose **⋯ → Subagents** to see the agents that work for the current conversation, with their model, account and progress. While there are some, the top of the chat also has an icon with their number.

- Read-only tasks on a Codex account start at once, up to four at a time. They use the quota of that account.
- Tasks that can edit files wait until you select **Run**. Only one of them runs at a time.
- To choose an account, the main agent gets your account names, their usage, the available models, and the Codex home folders. It never gets sign-in details.
- **Send results back to the main agent** is off by default. When it is on, results go to the provider of the main agent, for at most five automatic turns after each of your messages.

## Permission modes

| CLI | Modes |
|---|---|
| Claude Code | **Auto** when available, **Manual**, **Plan**, **Accept edits** |
| Codex | **Auto** when available, **Read-only**, **Workspace access** |
| Antigravity | **Manual**, **Plan**, **Accept edits** |

> **New Claude and Codex conversations start in Auto when the CLI offers it.** A conversation that you open again stays in Auto if it was in Auto. In Auto, the CLI can approve actions by its own rules. Choose another mode in the message box if you want to confirm each action.

There is no mode that skips all permissions. The CLI runs commands and edits files with your user rights, and VS Code cannot undo all of those changes.

## Plugins

Choose **⋯ → Manage plugins** to find, install, update and turn off plugins for each account. A plugin can run code on your computer, so install only plugins that you trust. Select **Restart** afterwards to use the changes in the open conversation.

## Settings

All settings start with `agentAccounts.`, the earlier name of this extension.

**Chat**

| Setting | Default | What it does |
|---|---|---|
| `defaultOpenMode` | `chat` | Open `chat` or `terminal` when you select an account name or press Ctrl/Cmd+Esc |
| `chat.enterToSend` | `true` | Send with Enter. When off, use Ctrl/Cmd+Enter |
| `chat.notifications` | `true` | Tell you when an agent needs an answer or finishes while the chat is hidden |
| `chat.showFixActions` | `true` | Show **Fix with…** in the light bulb menu |
| `chat.logTraffic` | `false` | Log the names of chat operations, without content |

**What agents get from the editor**

| Setting | Default | What it does |
|---|---|---|
| `chat.autosave` | `true` | Save a file with unsaved changes before Claude reads or changes it |
| `chat.reportProblems` | `true` | Tell Claude about new errors and warnings after it changes a file |
| `chat.readTerminals` | `true` | Let agents read the last commands of your VS Code terminals in the project |
| `chat.attachOpenFile` | `false` | Name the open file and the selected lines in your message. The agent gets the path, not the content |

**Accounts and usage**

| Setting | Default | What it does |
|---|---|---|
| `usage.refreshIntervalMinutes` | `10` | Minutes between usage updates while the window has focus. The minimum is 3 |
| `codex.usagePolling`, `antigravity.usagePolling` | `true` | Update usage in the background |
| `homeRoot` | `~/.agent-accounts` | Folder for the home folders of separate accounts |
| `claude.shareConfig` | `true` | Share your Claude Code configuration with separate accounts |
| `codex.useDaemon` | `false` | Let separate Codex accounts use the shared daemon |
| `terminal.reuseExisting` | `true` | Go to the open terminal of an account instead of starting another |
| `antigravity.isolatedAccounts` | `false` | Allow separate Antigravity accounts. Read [the steps](#separate-antigravity-accounts-experimental) first |
| `antigravity.linkHomeEntries` | `.gitconfig`, `.config/git` | Files that separate Antigravity accounts share with your home folder |

## Troubleshooting

| Problem | What to do |
|---|---|
| CLI not found | Check that the command works in a new terminal, then restart VS Code so that it picks up the new `PATH`. |
| No limits for a Claude account | They appear after the first message that you send with it. |
| Token expired | Open a terminal for the account so that the CLI can renew its sign-in, then select **Refresh**. |
| The Claude Agent SDK does not download | Check that VS Code can reach `registry.npmjs.org`, then open a new session. |
| No earlier sessions | The CLI lists sessions by folder. Open the same folder that you used before. |
| Commands fail on Windows with `%` or `!` | Use PowerShell instead of cmd. |

Something else? [Open an issue](https://github.com/thangws4/chaomao/issues).

## Privacy

- **Chaomao has no server and collects no telemetry.** Your messages go to the provider of the account you use, through its CLI.
- **Sign-in stays with the CLI.** Chaomao does not read or store your tokens. It asks the CLI who is signed in, and reads the account email from the CLI's configuration to show it.
- **Usage limits come from the command-line tools.** Codex and Antigravity are asked in the background. Claude Code reports its limits while you chat, so they can be older; the sidebar shows when they were last updated.
- **Downloads:** Chaomao itself connects only to `registry.npmjs.org`, once, for the Claude Agent SDK, and only after you agree.
- **Stored in VS Code:** account names, folders, plan, cached usage, open tabs, task names, session IDs, and the groups and marks of your sessions. Bookmarks store only a hash of the response. Conversations are not copied; the CLI keeps its own history.
- **Terminal output** of commands in the project stays in memory, at most 20 commands. It goes to a provider only when an agent asks for it. Likely secrets are hidden, but some can be missed.
- **The log** (Output panel) stays on your computer. It has no messages of the chat. When a command-line tool ends unexpectedly, the log keeps the last lines of its error output, with likely secrets hidden.
- **Removing an account** from the list keeps its home folder unless you choose to delete it. Deleting it can permanently remove its sign-in and history.

## Contributing

[CONTRIBUTING.md](CONTRIBUTING.md) explains how to build Chaomao and run its tests. Every release is listed in the [changelog](CHANGELOG.md).

## Legal

Chaomao is an independent project. It is not made, endorsed or supported by Anthropic, OpenAI or Google. Claude, Codex and Antigravity are names of their owners' products. You need your own account for each service, and its terms apply to how you use it.

The MIT license covers Chaomao's own code. The package also contains third-party open-source software, listed in `ThirdPartyNotices.txt`. The Claude Agent SDK is not part of the package. It is © Anthropic PBC, and [Anthropic's terms](https://code.claude.com/docs/en/legal-and-compliance) apply to it.
