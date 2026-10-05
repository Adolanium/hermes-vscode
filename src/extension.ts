import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import { AgentHost } from "./agentHost";
import { ChatController, type ChatDeps } from "./chat";
import { DiffReview } from "./diffReview";

const VIEW_ID = "hermes.chat";
const PANEL_TYPE = "hermes.panel";
const SIDEBAR_SESSION_KEY = "hermes.sidebarSession";

interface PanelState {
  sessionId?: string;
}

export function activate(context: vscode.ExtensionContext): void {
  const log = vscode.window.createOutputChannel("Hermes Agent", { log: true });
  const host = new AgentHost(log);
  const diff = new DiffReview();
  const dist = vscode.Uri.joinPath(context.extensionUri, "dist");
  let sidebar: ChatController | undefined;
  let lastActive: ChatController | undefined;
  const owners = new Map<string, ChatController>();

  const prepare = (webview: vscode.Webview) => {
    webview.options = { enableScripts: true, localResourceRoots: [dist] };
    webview.html = html(webview, dist);
  };

  const makeDeps = (
    reveal: () => void, persist: (id: string | undefined) => void, onTitle: (title: string) => void, self: () => ChatController,
  ): ChatDeps => ({
    host, diff, log, reveal, persist, onTitle, owners,
    onFocus: (focused) => {
      if (focused) lastActive = self();
      void vscode.commands.executeCommand("setContext", "hermes.chatFocused", focused);
    },
  });

  const openPanel = (panel: vscode.WebviewPanel, sessionId: string | undefined) => {
    panel.iconPath = vscode.Uri.joinPath(context.extensionUri, "media", "hermes-glyph.svg");
    prepare(panel.webview);
    // The webview remembers its session through vscode.setState so the serializer can restore it.
    const chat: ChatController = new ChatController(panel.webview, makeDeps(
      () => panel.reveal(undefined, true), () => undefined, (title) => (panel.title = title || "Hermes"), () => chat,
    ), sessionId);
    lastActive = chat;
    panel.onDidChangeViewState(() => panel.active && (lastActive = chat));
    panel.onDidDispose(() => {
      chat.dispose();
      if (lastActive === chat) lastActive = sidebar;
    });
    return chat;
  };

  const newPanel = () => {
    const panel = vscode.window.createWebviewPanel(PANEL_TYPE, "Hermes", { viewColumn: vscode.ViewColumn.Beside, preserveFocus: false }, {
      retainContextWhenHidden: true, enableFindWidget: true,
    });
    openPanel(panel, undefined).focus();
  };

  /** The chat a palette command should act on: the last one used, revealing the sidebar if none. */
  const activeChat = async (): Promise<ChatController | undefined> => {
    if (lastActive) return lastActive;
    await vscode.commands.executeCommand(`${VIEW_ID}.focus`);
    return sidebar;
  };

  context.subscriptions.push(
    log, host, diff,
    vscode.window.registerWebviewViewProvider(VIEW_ID, {
      resolveWebviewView(view) {
        prepare(view.webview);
        const restore = context.workspaceState.get<string>(SIDEBAR_SESSION_KEY);
        const chat: ChatController = new ChatController(
          view.webview,
          makeDeps(
            () => view.show(true), (id) => void context.workspaceState.update(SIDEBAR_SESSION_KEY, id),
            (title) => (view.description = title), () => chat,
          ),
          restore,
        );
        sidebar = chat;
        lastActive ??= chat;
        view.onDidChangeVisibility(() => view.visible && (lastActive = chat));
        view.onDidDispose(() => {
          chat.dispose();
          sidebar = undefined;
          if (lastActive === chat) lastActive = undefined;
        });
      },
    }, { webviewOptions: { retainContextWhenHidden: true } }),
    vscode.window.registerWebviewPanelSerializer(PANEL_TYPE, {
      async deserializeWebviewPanel(panel, state: PanelState | undefined) {
        openPanel(panel, state?.sessionId);
      },
    }),
    vscode.commands.registerCommand("hermes.openInTab", newPanel),
    vscode.commands.registerCommand("hermes.focus", async () => (await activeChat())?.focus()),
    vscode.commands.registerCommand("hermes.blur", () => vscode.commands.executeCommand("workbench.action.focusActiveEditorGroup")),
    vscode.commands.registerCommand("hermes.newChat", async () => (await activeChat())?.newChat()),
    vscode.commands.registerCommand("hermes.history", async () => (await activeChat())?.history()),
    // View-title buttons always act on the sidebar chat they sit above.
    vscode.commands.registerCommand("hermes.sidebar.newChat", () => sidebar?.newChat()),
    vscode.commands.registerCommand("hermes.sidebar.history", () => sidebar?.history()),
    vscode.commands.registerCommand("hermes.addSelection", async () => {
      const editor = vscode.window.activeTextEditor;
      if (editor) (await activeChat())?.addSelection(editor);
    }),
    vscode.commands.registerCommand("hermes.restart", () => host.restart()),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration("hermes.path")) void host.restart().catch(() => undefined);
    }),
    vscode.commands.registerCommand("hermes.showLogs", () => log.show()),
  );
}

function html(webview: vscode.Webview, dist: vscode.Uri): string {
  const nonce = randomBytes(16).toString("base64");
  const uri = (file: string) => webview.asWebviewUri(vscode.Uri.joinPath(dist, file)).toString();
  const csp = [
    "default-src 'none'",
    `img-src ${webview.cspSource} data:`,
    `style-src ${webview.cspSource}`,
    `font-src ${webview.cspSource}`,
    `script-src 'nonce-${nonce}'`,
  ].join("; ");
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${uri("codicon.css")}">
<link rel="stylesheet" href="${uri("webview.css")}">
<title>Hermes</title>
</head>
<body>
<div id="app"></div>
<script nonce="${nonce}" src="${uri("webview.js")}"></script>
</body>
</html>`;
}

export function deactivate(): void {}
