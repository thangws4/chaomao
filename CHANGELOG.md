# Changelog

Versions before 0.10.0 were named Agent Accounts.

## Unreleased

- Updated the Claude adapter to 0.120.1 and the Codex adapter to 2.18.0, for Codex 0.180.0. You do not need to download the Claude Agent SDK again.
- Fixed by the new Codex adapter: subagents went on after you stopped the response, a part of the output of a command could be missing, and the session history did not find sessions of a folder that you opened through a symbolic link.

## 0.17.9

- Fixed: the **Agent map** showed **Shell command** for Codex, Claude or Antigravity when the agent started it through a shell script, such as `bash run.sh`. It now looks into the script and shows the agent with its model, effort, account and progress.
- Fixed: when two commands waited and then started Codex with the same account, the **Agent map** gave both runs to the later command.

## 0.17.8

- When Codex sends nothing for over 2 minutes and no command runs, the chat now says that the connection may be lost. **Stop and continue** stops the response and asks Codex to continue where it left off; you can also keep waiting. Codex itself notices a lost connection only after 5 minutes.
- When Codex loses its connection and connects again, the chat shows this in the status line, and only until Codex goes on. Before, an error stayed in the conversation although nothing was wrong anymore.
- When a command-line tool ends unexpectedly, the chat says why, for example its exit code or that the system stopped it. The log of the extension also keeps the last lines of its error output.
- Files outside the open folder can now be opened from the chat. A complete path in a response, such as `/etc/hosts` or `~/notes/plan.md`, is a link if the file exists. The first click shows the full path and asks before it opens the file. A file that you attached from outside the folder opens with a click on its name in the sent message, until you reload the window. Before, a click on such a link only showed an error.

## 0.17.7

- A file of the open folder now stays in the text of the message as `@docs/guide.md`, in color, instead of a separate chip above the text. This works for files from `@`, **+** and Alt+K. Delete the name to leave the file out. Images and files from other folders are still chips.
- Sent messages show these files in their text too, and a click opens the file. **Edit message** and **Fork session from here** keep them attached.

## 0.17.6

- **AI Diff** has a new group, **Not clear which conversation**. It shows the changes that commands of two conversations can have made at the same time, with both commands. Before, these changes were left out.
- Changes that Claude's commands make in the background now go to the command that made them, also after the end of the turn.
- Changes that a tool of an MCP server or a notebook edit makes for Claude now go to that tool. Before, they went to the next command.
- Fixed: files that you saved in the editor, or that another program wrote between two commands, were shown as changes of the next command.
- Fixed: two conversations in folders inside each other still mixed their changes.

## 0.17.5

- Fixed: when two conversations worked in the same folder at the same time, **AI Diff** and the chat showed files that one agent changed also under a shell command of the other. A change now goes to the command that ran when the file was written. If commands of two conversations ran at that moment and neither names the file, it is shown under neither of them.

## 0.17.4

- New README with a quick start, a table of what works with each command-line tool, and screenshots of the new chat header. The extension itself did not change.

## 0.17.3

- The chat header is now one simple row. The name of the conversation replaces the tab bar: click it to see, change or close the open sessions. A dot next to the name shows that another session runs or needs you.
- **Session history** and **New session** are icons in the header. **⋯** has **Switch account** and **Subagents**. The logo next to the name also switches the account, and **Subagents** has its own icon while there are some.
- The message box has a new order: **+**, **/** and the mode are on the left, and the model with its effort is next to the send button.
- Fixed: a Claude conversation that you open again showed **Default (recommended)** instead of its model, such as **Opus 5.6**. The list of models no longer has this second entry for the same model.
- Fixed: with a theme that sets a contrast border, such as DTCode Light, each button of the header and the message box had a box around it. The model button has no border in any theme now, except under the pointer in high contrast.

## 0.17.1

- New tab bar in the chat. It has no scrollbar: the edges fade where more tabs are, the mouse wheel scrolls, and **⌄** lists all open sessions with longer names. Tabs that you do not use show their close button only under the pointer, and the state of an agent is a dot on its icon. **Subagents** is only an icon while there are none.
- Fixed on Windows: a file with unsaved changes was not saved for Claude if the path had other separators or case.
- Fixed on Windows: the agent list did not match a Codex run in another folder to its command.

## 0.17.0

- **Claude reads what you see.** A file with unsaved changes is saved before Claude reads or changes it. Before, Claude could work with an older version without telling you. If the file cannot be saved, Claude is told. To turn it off, use `agentAccounts.chat.autosave`.
- **Claude hears about new problems.** After an edit, Claude gets the errors and warnings that VS Code did not show before. This uses a little of your limit. To turn it off, use `agentAccounts.chat.reportProblems`.
- Claude and Codex can read the last commands of your VS Code terminals in the project, with exit code and output, for example after a failed test. They ask for it only when they need it. The output stays in memory, and likely secrets are hidden, but some can be missed. To turn it off, use `agentAccounts.chat.readTerminals`.
- Claude and Codex can list the files that are open in the editor when you refer to them. They get names, not content.
- **⋯** shows the version of the CLI, the model and the effort of the conversation.
- Updated the Claude adapter to 0.119.2 and the Claude Agent SDK to 0.3.355. Chaomao asks once to download the new SDK. A conversation that you open again now keeps its own model, also if your settings name another one.
- Fixed: the results of a task that go back to the main agent looked like a message from you. The chat now shows a small notice with the agent and the task, also in a conversation that you open again.
- Fixed: a task that failed after a step could return a remark such as “I will check” as its answer. It now returns the error.

## 0.16.5

- A change that you open from **AI Diff** has the buttons **←** and **→**. They open the previous or next change of the list in the same tab, and the title shows the place, such as `timer.ts (2/7)`.
- Fixed: the files that **@** finds came in a different order each time, so **Enter** could attach another file than before. The shortest path is now first.

## 0.16.4

- **AI Diff** shows only changes that are not committed yet. A change leaves the list after you commit or discard it, also from a terminal. Before, some committed changes came back after a reload and others did not. Folders without Git still show all changes.

## 0.16.3

- The chat no longer adds the file that is open in the editor to your messages, and its chip above the message box is gone. To get it back, turn on `agentAccounts.chat.attachOpenFile`. **Alt+K** and **@** still attach a file when you want it.

## 0.16.2

- Fixed: after Claude shortened a long conversation, the reopened chat showed its internal summary as a message from you. It is now a **Compact conversation** step, and you can open it to read the summary.
- Changes in a response start at the same edge as the icon of their step, so lines have more room.

## 0.16.1

- Fixed: if you opened a folder through a symbolic link, the chat and **AI Diff** did not show the edits of an agent. **Edit in the editor**, links with a full path, and files from the Source Control view did not work either.
- Fixed: in a long conversation, new messages could stay behind **Later messages**, and the chat did not follow the response again after you scrolled to the end. Sending a message now also shows the newest message.
- The second **Subagents** button above the message box is gone. The one at the top opens the same Agent map and counts the agents that work now.
- Changes in a response are easier to read: clear colors for added and removed lines in every theme, a mark at the edge, and code in the colors of its language.

## 0.16.0

Editing and reviewing
- **Edit in the editor** on a permission card opens the proposed change as a diff. Change the right side, or take back single changes with the arrows of VS Code, then choose **Allow**. Claude gets your version. For Codex and Antigravity, Chaomao saves your version and tells the agent what you changed.
- **Fix with…** in the light bulb menu sends a problem in your code to the chat. A failed test, a notebook cell, and files with merge conflicts have their own button. Claude and Codex can also read the problems that VS Code shows for the project.
- **Alt+K** attaches the file with the selected lines instead of a copy of the text. A file with unsaved changes still sends the text.
- Your message names the file that is open in the editor, and the selected lines. Select its chip above the message box to leave it out, or turn off `agentAccounts.chat.attachOpenFile`.

Chat
- **Several messages can wait.** Send up to 20 while the agent works. They go out one after the other. You can edit each one, or send it into the current response.
- Work in the background and waiting messages have a new, quieter design: one card for each list.
- Open the chat in an editor tab or in its own window with **⋯**. Your draft moves with it.
- The session list can rename and delete sessions, put them in groups, archive them, and mark them as unread. Renaming and deleting need a CLI that offers it.
- Responses show math between `$…$`, `$$…$$`, `\(…\)` and `\[…\]`.
- **+ → Write in an editor** gives a long message more room. **Dictate** uses the extension VS Code Speech from Microsoft.
- **⋯ → Continue a cloud session…** opens the list of your Claude cloud sessions in a terminal.
- If a CLI is missing, Chaomao puts its official install command in a terminal. You start it yourself.

AI Diff and Agent map
- **AI Diff** shows the file icons of your VS Code icon theme.
- Fixed: the **Agent map** could show **System default** for an agent that a command started with another account. It now reads the account from the command, and shows none if it is not certain.

## 0.15.0

- The **+** button in the message box opens a menu:
  - **Attach file** adds files from your computer, also from outside the project. PNG, JPEG and WebP images go with the message; the agent opens other files itself.
  - **Mention file** searches the files of the project, as when you type `@`.
  - **Browse the web** (Claude) gives Claude the tools of Claude in Chrome. The conversation opens again with them and keeps its messages. This needs the Claude extension in Chrome. After you reload the window, select it again.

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
