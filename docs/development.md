# Development and tests

## Build

You need Node.js 22 or later and a local Hermes Agent for manual testing.

```sh
npm install
npm run build        # bundle into dist/
npm run watch        # rebuild on change
npm run typecheck    # extension and webview projects
npm test             # unit tests
npm run package      # typecheck, production build, hermes-vscode-<version>.vsix
```

To run the extension from source, open this folder in VS Code and press `F5`. Or start VS Code with `--extensionDevelopmentPath=<this folder>`.

## Tests

`npm test` runs Node's test runner on `test/*.test.ts` with Node's built-in TypeScript type stripping. The tests cover the JSON-RPC framing, the transcript model, and the line diff. Modules under test must use erasable TypeScript only: no parameter properties or enums, and imports with `.ts` extensions.

## Check against real Hermes

`scripts/probe.mjs` starts `hermes acp`, runs one turn, and prints every protocol message:

```sh
node scripts/probe.mjs "Read README.md and summarize it" --cwd <folder>
node scripts/probe.mjs "..." --deny               # deny approval requests
node scripts/probe.mjs "..." --cancel-after 5000  # cancel after 5 seconds
node scripts/probe.mjs --load <session-id>        # replay a session
node scripts/probe.mjs                            # list sessions for the folder
```

Use it to see what Hermes sends before you change how the extension handles it.

## Drive the UI

`scripts/cdp.mjs` controls a separate VS Code instance through the Chrome DevTools Protocol. It never sends input to your desktop. Start an isolated instance with the debugging port open. On Windows, clear `ELECTRON_RUN_AS_NODE` first, or `Code.exe` runs as plain Node:

```sh
Code --user-data-dir=<temp dir> --extensions-dir=<temp dir> \
  --remote-debugging-port=9333 --extensionDevelopmentPath=<this folder> <test folder>
```

Then:

```sh
node scripts/cdp.mjs command "Hermes: Focus Chat Input"
node scripts/cdp.mjs keys "What does this project do?" Enter
node scripts/cdp.mjs shot out.png [x y width height]
node scripts/cdp.mjs eval vscode-webview "<js>"   # chat DOM is in #active-frame
```

`scripts/resize-window.ps1` sets the isolated window's size on Windows, for consistent screenshots.

## Icons

`scripts/make-icons.mjs <hermes-agent checkout>` regenerates `media/icon.png` and `media/hermes-glyph.svg` from the Hermes Agent artwork.

## Release

1. Update `version` in `package.json`.
2. Run `npm run package`.
3. Create a GitHub release with the `.vsix` attached.
