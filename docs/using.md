# Chat, context, and commands

This guide covers everyday use: sending messages, giving Hermes context, following its work, and managing sessions.

## Send a message

Type in the message box and press `Enter`. Press `Shift+Enter` for a new line.

While Hermes works, the chat shows **Working** with the elapsed time. Replies stream in as Markdown. Hermes' reasoning streams into a **Thinking** section. Click it to read the reasoning; it collapses when the reply starts.

You can send another message while Hermes is busy. Hermes either steers the current turn with it or queues it for the next turn. A queued message shows **Queued** until Hermes starts it.

To stop Hermes, press `Esc` or click the stop button.

## Give Hermes context

| Context | How | What Hermes receives |
|---|---|---|
| Current file | Shown as a chip under the message box. Click the chip to leave the file out. | A link to the file. Hermes reads it from disk. |
| Selected lines | Select lines in the editor. The chip shows the line range. | The selected text and its line range. |
| Other files | Type `@` and choose a file. | A link to each file. |
| A selection, from the editor | Press `Alt+K`, or right-click and choose **Hermes: Add Selection to Chat**. | The selected text and its line range. |
| Images | Paste an image into the message box. | The image, for vision-capable models. |

<p align="center"><img src="images/composer.png" width="420" alt="An attached file chip above the message"></p>

Hermes reads files from disk. Save your changes before you ask about them. Selected text is sent as it appears in the editor, saved or not.

## Follow Hermes' work

Each tool call appears as a row with an icon, an action, and a status:

| Status | Meaning |
|---|---|
| Spinner | Running |
| Check mark | Finished |
| Red error icon | Failed or denied |

Click a row to see its details: file contents Hermes read, search results, command output, or the diff of an edit. Click a file path to open the file. Edit rows show their diff by default. Click **Open diff** to view it in VS Code's diff editor.

<p align="center"><img src="images/activity.png" width="420" alt="A finished turn: commands, an edit with its diff, and the explanation"></p>

When Hermes keeps a task list, the chat shows it as a **Plan** with a progress count.

## Hermes commands

Type `/` at the start of a message to list the commands Hermes offers. They include:

| Command | Does |
|---|---|
| `/model <name>` | Switch the session's model |
| `/compress` | Compress the conversation to free context |
| `/steer <guidance>` | Add guidance to the running turn |
| `/queue <prompt>` | Run a prompt after the current turn |
| `/context` | Show message counts |
| `/tools` | List the available tools |
| `/help` | List all commands |

The list comes from your Hermes installation, so it can include more commands.

## Choose a model

The model name appears at the bottom right of the message box. Click it to choose from the models of your configured providers. The change applies to the current session only. To change your default model, run `hermes model`.

The **context** figure next to the model shows how much of the model's context window the conversation uses. It turns amber at 80%.

## Sessions

Hermes saves each conversation after its first message.

- **New chat:** click **+** in the view title, or run **Hermes: New Chat**.
- **Resume a session:** click the history icon, or run **Hermes: Resume Past Session…**. The list shows this workspace's sessions, titled by Hermes. The chat loads the full transcript, including tool calls.
- **After a reload:** each chat reopens its last session, in the side bar and in editor tabs.

A session is shown in one view at a time. If you resume a session that is open elsewhere, VS Code switches to that view.

## Keyboard shortcuts

| Keys | Action |
|---|---|
| `Enter` / `Shift+Enter` | Send / new line |
| `Esc` | Stop Hermes, deny a pending approval, or close a menu |
| `1`–`4` | Choose an approval option when the approval card has focus |
| `Shift+Tab` | Switch approval mode |
| `↑` / `↓` in an empty message box | Recall earlier messages |
| `Ctrl+Esc` (`Cmd+Esc`) | Move focus between the editor and the chat |
| `Ctrl+Shift+Esc` (`Cmd+Shift+Esc`) | Open a chat in an editor tab |
| `Alt+K` | Add the editor selection to the chat |
| `Ctrl+Enter` (`Cmd+Enter`) in a proposal diff | Accept the proposed edit |

## Commands

All commands are in the Command Palette under **Hermes**:

| Command | Does |
|---|---|
| Open in New Tab | Open a chat in an editor tab |
| New Chat | Start a new session in the current chat |
| Resume Past Session… | Load an earlier session |
| Focus Chat Input | Focus the message box |
| Add Selection to Chat | Attach the editor selection |
| Accept Proposed Edit / Reject Proposed Edit | Answer the edit shown in the diff editor |
| Restart Hermes | Restart the Hermes process. Chats reload their sessions. |
| Show Logs | Open Hermes' log output |
