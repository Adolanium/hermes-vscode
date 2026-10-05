# Hermes Agent for VS Code

Work with the Hermes Agent installed on your computer from a chat view in VS Code. Hermes reads and edits your workspace, runs commands, and searches the web. It uses your existing Hermes configuration: providers, credentials, models, memory, skills, plugins, and MCP servers.

The extension starts `hermes acp`, Hermes' own Agent Client Protocol server. The extension does not run any agent logic itself, and it does not read or store credentials.

## Features

- **Streaming chat.** Replies stream in as rendered Markdown. Hermes' reasoning streams into a collapsible "Thinking" section.
- **Tool activity.** Each tool call is a compact row with its status: read, edit, search, run, fetch, delegate, and so on. Click a row to expand its output. Click a file path to open the file at that location.
- **Edit approvals with diff review.** When Hermes wants to change a file, an approval card shows the diff inline. VS Code also opens a side-by-side diff editor with **Accept** and **Reject** buttons in the editor title bar (`Ctrl+Enter` accepts). The card and the diff editor answer the same request.
- **Command approvals.** When Hermes escalates a risky command to you, the card shows the command and the reason it was flagged. It offers Hermes' options: allow once, allow for this session, allow always, or deny.
- **Approval modes.** *Default* asks before each edit. *Accept Edits* auto-approves edits inside the workspace. *Don't Ask* auto-approves all edits except sensitive paths. Press `Shift+Tab` to switch. These are Hermes' ACP modes.
- **File context.** The current file, or the selected lines, is offered as context for your message; click the chip to leave it out. Type `@` to attach other workspace files, or press `Alt+K` in the editor to send the current selection. You can also paste images into the message box.
- **Hermes commands.** Type `/` to list the commands Hermes offers, such as `/compress`, `/steer`, and `/queue`.
- **Sessions.** Conversations are stored by Hermes. The chat reopens where you left it after VS Code reloads. Use **Resume Past Session** (the history icon) to load an earlier session for this workspace with its full transcript.
- **Model per session.** Click the model name to choose another model from your configured providers. The change applies to that session only.
- **Steering and stopping.** Messages sent while Hermes is working steer or queue the current turn. Press `Esc` or the stop button to cancel.
- **Sidebar or editor tab.** The chat lives in the activity bar and can also open in editor tabs (`Ctrl+Shift+Esc`). One Hermes process serves all views.
- **Theme-native.** All colors come from your VS Code theme, including high-contrast themes.

## Requirements

- VS Code 1.95 or later.
- [Hermes Agent](https://github.com/NousResearch/hermes-agent) installed, with a provider configured (`hermes model`).
- The ACP extra installed. Check it with `hermes acp --check`. If the check fails, follow Hermes' [ACP setup](https://github.com/NousResearch/hermes-agent/blob/main/website/docs/user-guide/features/acp.md).

## Setup

1. Install the extension: **Extensions › … › Install from VSIX…** and select `hermes-vscode-0.1.0.vsix`. Or run:
   ```sh
   code --install-extension hermes-vscode-0.1.0.vsix
   ```
2. Open a folder and click the Hermes icon in the activity bar.
3. If Hermes is not found, click **Set Hermes path** and set `hermes.path` to your `hermes` launcher. Default locations:
   - Windows: `%LOCALAPPDATA%\hermes\bin\hermes.cmd`
   - macOS and Linux: `~/.local/bin/hermes`

## Keyboard

| Keys | Action |
|---|---|
| `Enter` / `Shift+Enter` | Send / new line |
| `Esc` | Stop Hermes, deny a pending approval, or close a menu |
| `1`–`4` | Choose an approval option (when the approval card is focused) |
| `Shift+Tab` | Switch approval mode |
| `↑` / `↓` in an empty box | Recall earlier messages |
| `Ctrl+Esc` (`Cmd+Esc`) | Move focus between the editor and the chat |
| `Ctrl+Shift+Esc` | Open a chat in a new editor tab |
| `Alt+K` | Add the editor selection to the chat |
| `Ctrl+Enter` in a proposal diff | Accept the proposed edit |

## Settings

| Setting | Default | Description |
|---|---|---|
| `hermes.path` | empty | Path to the `hermes` launcher. Leave empty to auto-detect. |
| `hermes.openDiffOnEditApproval` | `true` | Open the diff editor when Hermes asks to edit a file. |

Use **Hermes: Show Logs** to see Hermes' stderr output, and **Hermes: Restart Hermes** to restart the process. Restarting stops any running turn. Each chat then reloads its session.

## Limitations

- **Command approvals depend on your Hermes policy.** In Hermes' default `smart` approval mode, a judge model auto-resolves most flagged commands. Only escalations reach the editor. The extension does not change your approval settings.
- **Edits are accepted or rejected as a whole.** The proposal diff is read-only. To change a proposal, reject it and tell Hermes what you want instead.
- **Multi-file patches** arrive from Hermes as one patch text. They appear as patch text, not as per-file diffs.
- **Hermes works on files on disk.** Unsaved changes in an editor are not visible to Hermes, except for selected text you attach.
- **Command output appears when the command finishes.** It does not stream while the command runs.
- **Resumed transcripts** contain messages, reasoning, and tool calls. They omit attachment chips and the diffs of past approvals.
- **One view per session.** Resuming a session that is open in another view switches to that view.
- **Multi-root workspaces** use the first folder as Hermes' working directory and as the session-history scope.
- Code blocks are not syntax-highlighted.

## Development

```sh
npm install
npm run build        # or: npm run watch
npm test             # unit tests (Node's test runner)
npm run typecheck
npm run package      # produces hermes-vscode-<version>.vsix
```

Press `F5` with this folder open, or launch VS Code with `--extensionDevelopmentPath=<this folder>`, to run the extension.

`scripts/probe.mjs` drives a real `hermes acp` from the command line and prints every protocol message. Use it to see what Hermes sends. `scripts/make-icons.mjs` regenerates the icons from a hermes-agent checkout.

## Project layout

```
src/extension.ts   activation, views, commands
src/agentHost.ts   the shared `hermes acp` process: start, crash, restart
src/hermes.ts      launcher discovery and the typed ACP client
src/rpc.ts         newline-delimited JSON-RPC over stdio
src/chat.ts        one chat view ↔ one Hermes session: prompts, approvals, context, history
src/diffReview.ts  proposal diffs in VS Code's diff editor
src/webview/       the chat UI (no framework): timeline model, rendering, composer, styles
```

## License

MIT. This is an independent extension for Hermes Agent. The Hermes mark comes from the MIT-licensed hermes-agent repository. See `THIRD-PARTY-NOTICES.md`, which is included in the package.
