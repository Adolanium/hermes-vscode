# Get started

This guide installs the extension and connects it to the Hermes Agent on your computer.

## Requirements

- **VS Code** 1.95 or later.
- **Hermes Agent** installed, with a model provider configured. To configure one, run `hermes model`.
- **Hermes' ACP support.** Most installs include it. To check, run:

  ```sh
  hermes acp --check
  ```

  The command should print `Hermes ACP check OK`. If it fails, install the ACP extra. See Hermes' [ACP documentation](https://github.com/NousResearch/hermes-agent/blob/main/website/docs/user-guide/features/acp.md).

You do not need an account, an API key, or a separate model configuration for the extension. It uses the providers you set up in Hermes.

## Install the extension

1. Download `hermes-vscode-<version>.vsix` from the [latest release](https://github.com/Adolanium/hermes-vscode/releases/latest).
2. In VS Code, open the Extensions view. Choose **… › Install from VSIX…** and select the file.

Do not double-click the `.vsix` file. On Windows with Visual Studio installed, that opens the Visual Studio installer, which fails with *One or more extensions are for Visual Studio Code*.

You can also install it from a terminal:

```sh
code --install-extension hermes-vscode-0.1.0.vsix
```

To build the package from source, see [Development and tests](development.md).

## Open the chat

1. Open a folder. Hermes works in the first folder of the workspace.
2. Click the Hermes icon in the activity bar.

The chat shows **Connecting to your local Hermes…** while Hermes starts. This takes a few seconds the first time. When the message box shows your model name, Hermes is ready.

<p align="center"><img src="images/empty.png" width="360" alt="The chat view, ready for a first message"></p>

Try one of these:

- *What does this project do?*
- *Why does `npm test` fail?*
- *Add input validation to the function I selected.*

To move the chat to the secondary side bar, drag the Hermes icon there. To open a chat in an editor tab, press `Ctrl+Shift+Esc` (`Cmd+Shift+Esc` on macOS).

## How the extension finds Hermes

The extension looks for the `hermes` launcher in this order:

1. The `hermes.path` setting, if set.
2. The installer's default location:
   - Windows: `%LOCALAPPDATA%\hermes\bin\hermes.cmd`
   - macOS and Linux: `~/.local/bin/hermes`
3. Your `PATH`.

If the chat shows **Hermes is not running**, click **Set Hermes path** and enter the full path to your launcher. To print the path, run `where hermes` on Windows or `command -v hermes` on macOS and Linux. The extension restarts Hermes when the setting changes.

## Next steps

- [Chat, context, and commands](using.md)
- [Approvals and diff review](approvals.md)
- [Settings and troubleshooting](troubleshooting.md)
