# Settings and troubleshooting

## Settings

| Setting | Default | Description |
|---|---|---|
| `hermes.path` | empty | Full path to the `hermes` launcher. Leave empty to auto-detect. Changing it restarts Hermes. |
| `hermes.openDiffOnEditApproval` | `true` | Open VS Code's diff editor when Hermes asks to edit a file. |

Models, providers, tools, memory, and the approval policy are Hermes configuration. Change them with `hermes model`, `hermes config`, or Hermes' `config.yaml`.

## Logs

Run **Hermes: Show Logs** to open the **Hermes Agent** output channel. It shows how the extension started Hermes and everything Hermes writes to its log stream. Include it when you report a problem.

## Common problems

### "Hermes is not running" with "Set Hermes path"

The extension could not find the launcher. Click **Set Hermes path**, or set `hermes.path` to the output of `where hermes` (Windows) or `command -v hermes` (macOS, Linux).

### "Hermes is not running" with "Run Hermes setup"

Hermes was found but did not start. Check that `hermes acp --check` passes in a terminal. Click **Run Hermes setup** to run `hermes model` in a VS Code terminal and configure a provider. Then click **Try again**.

### "Hermes exited" during a conversation

The Hermes process stopped. A banner appears above the message box. Click **Reconnect**. Each chat reloads its session. Check the logs for the cause.

### Hermes does not see my latest changes

Hermes reads files from disk. Save the file and ask again. Selected text you attach is sent as it appears in the editor.

### A command ran without asking

Hermes' `smart` approval mode lets a judge model approve low-risk commands. See [command approvals](approvals.md#command-approvals) to require approval for every flagged command.

### The model list is short or a model is missing

The list shows models from providers that have credentials in Hermes. Add a provider with `hermes model`.

### A resumed session starts empty

Hermes saves a session after its first message. A chat that was opened but never used starts a new session when it is restored.

## Known limitations

- **Command approvals depend on your Hermes policy.** In `smart` mode, a judge model approves most flagged commands without asking you.
- **Edits are accepted or rejected as a whole.** The proposal diff is read-only.
- **Multi-file patches** arrive from Hermes as one patch. They appear as patch text, not as separate file diffs.
- **Unsaved changes are not visible to Hermes**, except selected text you attach.
- **Command output appears when the command finishes.** It does not stream while the command runs.
- **Resumed transcripts** include messages, reasoning, and tool calls. They do not include attachment chips or the diffs of past approvals.
- **One view per session.** Resuming a session that is open elsewhere switches to that view.
- **Multi-root workspaces** use the first folder as Hermes' working directory and session scope.
- **Code blocks are not syntax-highlighted.**
- **Tested on Windows only** so far.
