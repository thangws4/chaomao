# Changelog

Versions before 0.10.0 were named Agent Accounts.

## 0.14.1

- **AI Diff** is more compact: each request has one line with its title and its added and removed lines. The color of the dot shows the agent: orange for Claude Code, blue for Codex, and purple for Antigravity. Point at the line to see the full title, the agent, and the number of files. The reason for the edits also takes one line; point at it to read all of it.
- The resting bird is redrawn as a red-whiskered bulbul ("chào mào") with a crest, a red cheek and a pale breast.
- Select an image or a diagram in the chat to open it in an editor tab, where it has more room and you can zoom. Before, it opened in a small box inside the chat.

## 0.14.0

- **AI Diff** shows each request in a card with file type badges, numbered edits for repeated files, and a summary of added and removed lines.
- The Explorer has a **Chaomao** section with a flying bird for each running agent: orange for Claude Code, blue for Codex, and purple for Antigravity. When no agent runs, one gray bird rests. The changes of the agents (**AI Diff**) are now below the birds in the same section.
- After a response, Claude suggests your next message in the empty message box. Press **Tab** to use it, or type your own. It uses a little of your limit. To turn it off, set `"promptSuggestionEnabled": false` in the settings of Claude Code.
- The **↶** button under your message goes back to that point, as in the Claude Code extension. **Fork session from here** opens a new tab with everything before the message and puts the message in its box. **Rewind code to here** restores the files that Claude edited since then, after it shows you the list (Claude). **Fork session and rewind code** does both. The original conversation stays. After that, **AI Diff** and the counts leave out the changes that you took back, and the chat marks them.
- The row under your message is clearer: the time first, then buttons without boxes. Times use the 24-hour clock.
- **AI Diff** groups the changes by your request, newest first. Above the files is the reason that the agent gave for the edits.
- A response shows the changes of each finished edit directly, up to 40 lines per file instead of 10. **Open diff** shows all of it. Commands and their output stay closed until you select the step.
- Fixed: a Claude or Codex conversation in Auto went back to Manual or Read-only after you reloaded the window or opened it from the history. It now stays in Auto. A conversation in another mode does not change to Auto.
- Fixed: Claude accounts could show the weekly limit above the 5-hour limit. All accounts now show the shorter limit first.
- Fixed: the time and the buttons under your message could cover the first line of the answer.
- Fixed: the package did not contain the page for reviewing Claude's plans, so the plan tab stayed empty.

## 0.13.0

- The Explorer has an **AI Diff** section. It lists the files that the agents changed in the open conversations, with the added and removed lines. Select a file to open its diff.
- Select an attached image in the message box to open it. Only the **✕** removes it now.

## 0.12.0

- File names in a response, such as `index.html`, are links when the file exists. Select one to open it.
- When an agent changes files with a shell command, the step shows the changes and a diff, as for its edit tools. This needs a Git repository.
- The bubble of a short message fits its text.

## 0.11.1

- The Marketplace page has screenshots, categories, and links to the source code and issues. The extension itself works as in 0.11.0.

## 0.11.0

- Anthropic's Claude Agent SDK is no longer part of the package. The first time you chat with Claude, Chaomao asks to download it from npm (about 2 MB) and checks the file before it uses it.
- Chaomao no longer reads the Claude Code access token or calls the usage endpoint of Anthropic. Claude Code itself reports the limits while you chat, and the sidebar keeps the last values. **Refresh** on a Claude account now only checks who is signed in.
- Removed the setting `agentAccounts.claude.usagePolling`, which has no use anymore.
- The extension ID is now `dtcode-dev.chaomao`. VS Code treats it as a new extension, so remove the earlier one.

## 0.10.1

- Session history and the agent map work when you open a project through a symbolic link.
- On Windows, the agent map finds output files on a drive path and does not follow links.

## 0.10.0

- Agent Accounts is now **Chaomao**, with a new logo. Accounts, chats and settings stay.

## 0.9.2

- The main agent can tell the 5-hour limit from the weekly one when it chooses an account for a task.
- Starting a CLI reports an error when the system is out of file descriptors.

## 0.9.1

- Bookmark a response with the button next to **Copy response**, and find it again under **Bookmarks**.
- **⋯ → Maximize or restore chat** fills the window with the chat.
- The account menu is smaller and opens below its button.
- Menus and choosers close when you click elsewhere.

## 0.9.0

- **Manage plugins**: find, install, update, turn off and remove plugins and marketplaces for the account of the conversation.
- Claude's plans open in an editor tab where you can comment on the text and send your comments back.
- New permission cards show the full command or change, and let you tell the agent what to do instead.
- Change the model, effort and mode while the agent answers.
- Command steps show their purpose and a short output. **Open in editor** shows all of it.
- Tabs take their name from the first message. The header counts the changed lines of the conversation.
- Codex plugins of one account stay when the shared `config.toml` is copied again.

## 0.8.0

- Task results can go back to the main agent on their own. This is off by default.
- **Send now** adds a message to the current response of Claude or Codex.
- The account chooser shows what is left of each limit, and the chat warns you from 85% on.
- **Continue then** goes on after the limit resets.

## 0.7

- **Agent map** with the model, effort, account and progress of every subagent and background command.
- The main agent chooses the account, model and effort for the tasks that it hands out.
- Questions from Claude and Codex appear as cards that you can answer.
- Queued messages can be edited and are no longer lost when a turn fails.
- Images, Mermaid diagrams and Gantt charts in responses.
- New Claude and Codex conversations start in **Auto** when the CLI offers it.
- Notifications when an agent needs you while the chat is hidden.
- Chats are restored after VS Code restarts.

## 0.6

- Switch accounts in the same conversation, and choose what the next account gets to read.
- Subagents on other accounts, with your approval for tasks that can edit files.
- **Model**, **Effort** and permission mode pickers.
- English interface.

## 0.5

- Chat commands such as `/model`, `/sessions` and `/agent`, together with the commands of the CLI.

## 0.4

- Agent Chat moved to the Secondary Side Bar. Requires VS Code 1.106 or later.

## 0.3

- Agent Chat for Claude Code, Codex and Antigravity through the Agent Client Protocol.

## 0.1 and 0.2

- Several accounts per CLI, with usage limits and reset times in the sidebar and the status bar.
