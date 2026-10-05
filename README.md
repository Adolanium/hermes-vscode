<p align="center">
  <img src="media/icon.png" width="72" alt="Hermes Agent for VS Code icon">
</p>

<h1 align="center">Hermes Agent for VS Code</h1>

<p align="center">
  <b>Your own Hermes, working in your editor.</b><br>
  A chat view for the <a href="https://github.com/NousResearch/hermes-agent">Hermes Agent</a> on your computer, with its models, memory, skills, and tools.
</p>

<p align="center">
  <a href="https://github.com/Adolanium/hermes-vscode/releases/latest"><b>Download the extension</b></a> ·
  <a href="docs/getting-started.md"><b>Get started</b></a> ·
  <a href="docs/using.md">Read the guide</a>
</p>

<p align="center">
  <img src="docs/images/hero.png" alt="Hermes finds why npm test fails and asks to edit package.json, with the change shown inline and in VS Code's diff editor">
  <br><sub>Hermes traces a failing test to its cause and asks before it edits. The diff appears in the chat and in VS Code's diff editor.</sub>
</p>

## What you can do

- **Ask about your code.** Hermes reads the workspace, runs commands, and searches the web. Replies stream in as it works.
- **See every step.** Each file read, search, command, and edit appears as a row you can expand.
- **Stay in control of changes.** Hermes asks before it edits. Review the diff in the chat or side by side, then accept or reject.
- **Point at what matters.** The current file or selection goes with your message. Type `@` to attach more files, or paste a screenshot.
- **Pick up where you left off.** Conversations survive reloads and restarts. Resume any earlier session with its full transcript.

Hermes does the work. The extension starts the Hermes Agent already installed on your machine and shows what it does. Your providers, credentials, memory, skills, plugins, and MCP servers stay where they are.

## Get started

| 1. Check Hermes | 2. Install the extension | 3. Open the chat |
|---|---|---|
| Run `hermes acp --check`. It should print `Hermes ACP check OK`. | Download the `.vsix` from [Releases](https://github.com/Adolanium/hermes-vscode/releases/latest). Choose **Extensions › … › Install from VSIX…**. | Open a folder and click the Hermes icon in the activity bar. |
| New to Hermes? Install it and run `hermes model` first. | Or run `code --install-extension hermes-vscode-0.1.0.vsix`. Don't double-click the file; Windows opens it in Visual Studio. | Ask a question, or describe a change. |

The [getting started guide](docs/getting-started.md) covers requirements, finding the Hermes launcher, and first-run problems.

## In the chat

| Approve an edit | Attach files | Any theme |
|:---:|:---:|:---:|
| <img src="docs/images/approval.png" width="300" alt="Approval card with an inline diff and numbered options"> | <img src="docs/images/mentions.png" width="300" alt="The @ file picker above the message box"> | <img src="docs/images/light.png" width="200" alt="The chat in a light VS Code theme"> |
| Choose with the mouse or press `1`–`4`. `Esc` denies. | Type `@` to search the workspace. Selected files become chips. | Colors come from your VS Code theme, including high contrast. |

## Find the right guide

| Use the extension | Understand and change it |
|---|---|
| [Get started](docs/getting-started.md) | [How it works](docs/architecture.md) |
| [Chat, context, and commands](docs/using.md) | [Development and tests](docs/development.md) |
| [Approvals and diff review](docs/approvals.md) | [Third-party notices](THIRD-PARTY-NOTICES.md) |
| [Sessions and history](docs/using.md#sessions) | |
| [Keyboard shortcuts](docs/using.md#keyboard-shortcuts) | |
| [Settings and troubleshooting](docs/troubleshooting.md) | |

## Project status

Version 0.1.0 is the first release. It has been tested on Windows with Hermes Agent 0.21.5 and VS Code 1.140. macOS and Linux use the same code paths but have not been tested yet.

The extension talks to Hermes through its Agent Client Protocol (ACP) server, so it supports what Hermes supports over ACP. Known gaps:

- In Hermes' default `smart` approval mode, a judge model approves most flagged commands without asking you.
- Edits are accepted or rejected as a whole. The proposal diff is read-only.
- Command output appears when a command finishes, not while it runs.
- Code blocks are not syntax-highlighted.

[Troubleshooting](docs/troubleshooting.md#known-limitations) lists every known limitation.

## Affiliation and trademarks

Hermes Agent for VS Code is an **independent, community-made project**. It is not affiliated with, endorsed by, sponsored by, or supported by Nous Research.

"Hermes", "Hermes Agent", "Nous Research", and the Hermes Agent mascot are trademarks or brand assets of Nous Research. They appear here only to describe compatibility with Hermes Agent. The icon is derived from artwork in the MIT-licensed [hermes-agent](https://github.com/NousResearch/hermes-agent) repository.

## License

Project code and documentation are licensed under the [MIT license](LICENSE).

Bundled third-party code and artwork keep their own licenses. See [Third-party notices](THIRD-PARTY-NOTICES.md). The MIT license grants no rights to Nous Research's names or marks.
