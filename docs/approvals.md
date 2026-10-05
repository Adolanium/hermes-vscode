# Approvals and diff review

Hermes asks before it changes a file. It also asks before running a command that its safety checks escalate. This guide explains what you see and how each choice works.

## Edit approvals

When Hermes wants to write or patch a file, an approval card appears above the message box:

<p align="center"><img src="images/approval.png" width="460" alt="Approval card for an edit to package.json"></p>

The card shows the file and a diff of the proposed change. VS Code also opens the change in its diff editor, next to your code.

Answer in either place:

| Where | Accept | Reject |
|---|---|---|
| Approval card | Click **Allow edit**, or press `1` | Click **Deny**, press `2`, or press `Esc` |
| Diff editor | Click the check mark in the editor title, or press `Ctrl+Enter` | Click the X in the editor title |
| Command Palette | **Hermes: Accept Proposed Edit** | **Hermes: Reject Proposed Edit** |

Both places answer the same request. When you answer in one, the other closes.

Hermes applies an accepted edit itself, on disk. A rejected edit leaves the file unchanged, and Hermes is told that you denied it. To steer Hermes toward a different change, reject the edit and tell it what you want.

To review edits only in the chat, turn off `hermes.openDiffOnEditApproval`. You can still click **Review in editor** on the card.

## Approval modes

The mode control at the bottom left of the message box sets how Hermes handles edits in this session. Click it, or press `Shift+Tab` to cycle through the modes.

| Mode | Edits |
|---|---|
| **Default** | Ask before every edit. |
| **Accept Edits** | Apply edits inside the workspace and the temp folder without asking. Ask for files elsewhere. |
| **Don't Ask** | Apply all edits without asking. |

In every mode, Hermes still asks before editing sensitive paths such as `.env`, `.git`, `.ssh`, and private keys. These modes are Hermes' own ACP modes. Hermes stores the mode with the session.

## Command approvals

Hermes checks every terminal command against its dangerous-command rules. When a command matches and Hermes escalates it to you, the card shows the command and the reason it was flagged:

| Option | Effect |
|---|---|
| **Allow once** | Run this command this time. |
| **Allow for session** | Run matching commands without asking until the session ends. |
| **Allow always** | Add the command to Hermes' permanent allowlist. |
| **Deny** | Do not run it. |

Hermes decides which options to offer. Some commands only offer **Allow once** and **Deny**.

Whether a command reaches you depends on your Hermes approval policy, `approvals.mode` in Hermes' `config.yaml`:

| `approvals.mode` | Behavior |
|---|---|
| `smart` (Hermes' default) | A judge model reviews each flagged command. Commands it approves run without asking. Commands it denies or is unsure about reach the editor. A denied command offers only **Allow once** and **Deny**. |
| `manual` | Every flagged command reaches the editor. |
| `off` | Flagged commands run without asking. |

The extension never changes this setting. If you want to approve each flagged command yourself, set `approvals.mode: manual` in Hermes' configuration.

If you do not answer, Hermes denies the request after `approvals.timeout` seconds (300 by default). Stopping the turn also denies any pending request.
