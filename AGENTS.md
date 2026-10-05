# hermes-vscode

VS Code extension that drives the local Hermes Agent through `hermes acp` (Agent Client Protocol over stdio).

## Commands

- `npm run typecheck`: both the extension tsconfig and `src/webview/tsconfig.json`.
- `npm test`: `node --test "test/*.test.ts"` (Node type stripping; tested modules must use erasable TS syntax only, so no parameter properties or enums, and imports carry `.ts`).
- `npm run build`: esbuild into `dist/` (`extension.cjs`, `webview.js`, css, codicons, glyph). `dist` is wiped on each build.
- `npm run package`: typecheck, production build, `vsce package` producing `hermes-vscode-<version>.vsix`.

## Verifying against real Hermes

- `node scripts/probe.mjs "<prompt>" --cwd DIR [--deny] [--load ID] [--cancel-after MS]` prints every ACP frame.
- UI: launch an isolated VS Code with CDP (clear `ELECTRON_RUN_AS_NODE` first or Code.exe runs as Node):
  `Code.exe --user-data-dir=<tmp> --extensions-dir=<tmp> --remote-debugging-port=9333 --extensionDevelopmentPath=<repo> <folder>`,
  then `node scripts/cdp.mjs command|keys|click|drag|eval|shot`. Webview DOM lives in `#active-frame` inside the `vscode-webview` iframe target.
  `scripts/resize-window.ps1 -Profile <user-data-dir name>` sizes that window for screenshots.

## Docs

User docs live in `docs/` (README links them from tables). Screenshots in `docs/images/` come from a real Hermes run in an isolated
profile; regenerate them rather than editing. Keep `docs/troubleshooting.md#known-limitations` current when behavior changes.

## Hermes ACP facts this code relies on

- The launcher's `--print-runtime-command -- acp` prints the direct interpreter argv (JSON array).
- `session/load` of an unknown id returns `{}`, not null; a real load always includes `modes`.
- Hermes replays history as `session/update` before the load response; it does not echo live user prompts, only drained queued ones.
- Permission request ids can be `0`. Edit approvals carry a `diff` content block; terminal approvals carry `rawInput.command/description`.
- Sessions created without a prompt are not persisted.
