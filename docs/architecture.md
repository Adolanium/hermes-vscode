# How it works

The extension is a client for Hermes' [Agent Client Protocol](https://agentclientprotocol.com) (ACP) server. Hermes runs the agent: model calls, tools, memory, approvals, and session storage. The extension starts Hermes, shows what it does, and answers its questions.

```text
┌────────────────────────── VS Code ──────────────────────────┐
│  Chat webviews (side bar, editor tabs)                      │
│        │ postMessage                                        │
│  Chat controllers ── diff review (VS Code diff editor)      │
│        │                                                    │
│  Agent host: one `hermes acp` process                       │
└────────┼────────────────────────────────────────────────────┘
         │ JSON-RPC over stdio (ACP v1)
┌────────┴──────────── Hermes Agent ──────────────────────────┐
│  sessions · models · tools · memory · skills · approvals    │
│  ~/.hermes config, credentials, state.db                    │
└─────────────────────────────────────────────────────────────┘
```

## Starting Hermes

The extension finds the `hermes` launcher (see [Get started](getting-started.md#how-the-extension-finds-hermes)). It asks the launcher for its exact interpreter command line with `hermes --print-runtime-command -- acp`. Then it starts that command directly, so the extension can stop Hermes and its tool processes cleanly. Older launchers without this flag are started as `hermes acp`.

One Hermes process serves every chat view; ACP carries many sessions over one connection. If the process exits, every chat shows a reconnect banner. After a restart, each chat reloads its session.

The extension does not read Hermes' configuration or credentials, and it does not pass any of its own. Hermes loads them as it does in a terminal.

## Protocol use

| Need | ACP |
|---|---|
| Start a conversation | `session/new` with the workspace folder as `cwd` |
| Resume a conversation | `session/load`. Hermes replays the transcript as updates. |
| List past conversations | `session/list` for the workspace folder |
| Send a message | `session/prompt` with text, `resource_link` (files), `resource` (selections), and `image` blocks |
| Stop | `session/cancel` |
| Approval mode, model | `session/set_mode`, `session/set_model` |
| Streamed output | `session/update`: message and thought chunks, tool calls and updates, plans, commands, usage, titles |
| Approvals | `session/request_permission`, answered from the approval card or the diff editor |

The extension tells Hermes it offers no file-system or terminal methods. Hermes reads and writes files and runs commands itself, in the workspace folder.

## Source layout

| Path | Responsibility |
|---|---|
| `src/extension.ts` | Activation, views, commands, keybindings |
| `src/agentHost.ts` | The shared Hermes process: start, crash, restart, setup |
| `src/hermes.ts` | Launcher discovery and the typed ACP client |
| `src/rpc.ts` | Newline-delimited JSON-RPC over stdio |
| `src/chat.ts` | One chat view and one session: prompts, approvals, editor context, history |
| `src/diffReview.ts` | Proposed edits in VS Code's diff editor, with accept and reject |
| `src/acpTypes.ts`, `src/protocol.ts` | ACP wire types, and the messages between the extension and the webview |
| `src/webview/timeline.ts` | Folds ACP updates into the transcript model |
| `src/webview/render.ts`, `main.ts`, `styles.css` | The chat UI. No framework; Markdown via `marked`; icons from codicons. |
| `src/webview/lineDiff.ts` | Line diffs for inline previews |

## Security

- The webview runs under a strict Content Security Policy. Scripts need a per-load nonce, and no remote content loads.
- Markdown from the model is rendered with raw HTML shown as text. Links open through VS Code.
- Approvals are never answered automatically. A closed view, a cancelled turn, or a lost connection answers pending requests with *cancelled*, which Hermes treats as a denial.
