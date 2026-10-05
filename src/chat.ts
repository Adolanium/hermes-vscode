// Binds one chat webview to one Hermes ACP session: forwards updates, runs prompts, routes
// approvals to the webview and the diff editor, and supplies editor context.
import os from "node:os";
import path from "node:path";
import * as vscode from "vscode";
import type { ContentBlock, PermissionOption, SessionSetup, ToolCallFields } from "./acpTypes";
import type { AgentHost } from "./agentHost";
import type { DiffReview } from "./diffReview";
import type { HermesAgent, SessionListener } from "./hermes";
import type { FileMention, HostMessage, ImageAttachment, WebviewMessage } from "./protocol";

interface PendingPermission {
  resolve: (optionId: string | null) => void;
  toolCall: ToolCallFields;
  options: PermissionOption[];
  reviewId?: string;
}

export interface ChatDeps {
  host: AgentHost;
  diff: DiffReview;
  log: vscode.LogOutputChannel;
  /** Brings this chat into view without stealing focus from the editor. */
  reveal: () => void;
  /** Remembers the session so the view can resume it after a reload. */
  persist: (sessionId: string | undefined) => void;
  onFocus: (focused: boolean) => void;
  /** Hermes titled the session (shown on the tab or view header). */
  onTitle: (title: string) => void;
  /** Which chat shows each session. A session lives in one view so its replay and approvals have one home. */
  owners: Map<string, ChatController>;
}

function workspaceCwd(): string {
  return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? os.homedir();
}

function toMention(editor: vscode.TextEditor): FileMention | null {
  const doc = editor.document;
  if (doc.uri.scheme !== "file") return null;
  const label = vscode.workspace.asRelativePath(doc.uri, false);
  const sel = editor.selection;
  if (sel.isEmpty) return { path: doc.uri.fsPath, label };
  // A selection ending at column 0 of a line does not include that line.
  const end = sel.end.character === 0 && sel.end.line > sel.start.line ? sel.end.line : sel.end.line + 1;
  return { path: doc.uri.fsPath, label, range: { start: sel.start.line + 1, end } };
}

export class ChatController implements vscode.Disposable {
  private sessionId: string | undefined;
  private ready: Promise<string> | undefined;
  private setup: SessionSetup = {};
  private inflight = 0;
  private readonly permissions = new Map<number, PendingPermission>();
  private nextPermission = 1;
  private editorMention: FileMention | null = null;
  private mentionTimer: NodeJS.Timeout | undefined;
  private readonly cwd = workspaceCwd();
  private readonly disposables: vscode.Disposable[] = [];

  constructor(private readonly webview: vscode.Webview, private readonly deps: ChatDeps, private restoreId: string | undefined) {
    this.disposables.push(
      webview.onDidReceiveMessage((m: WebviewMessage) => void this.handle(m)),
      deps.host.onState((state) => this.post({ type: "connection", state })),
      deps.host.onRestart(() => void this.reattach()),
      vscode.window.onDidChangeActiveTextEditor(() => this.trackEditor()),
      vscode.window.onDidChangeTextEditorSelection(() => this.trackEditor()),
    );
  }

  /** Inserts the active selection as a mention and focuses the composer. */
  addSelection(editor: vscode.TextEditor): void {
    const mention = toMention(editor);
    if (mention) this.post({ type: "mention", mention });
    this.post({ type: "focus" });
  }

  focus(): void {
    this.post({ type: "focus" });
  }

  reveal(): void {
    this.deps.reveal();
    this.focus();
  }

  newChat(): void {
    void this.handle({ type: "newChat" });
  }

  history(): void {
    void this.handle({ type: "history" });
  }

  private post(message: HostMessage): void {
    void this.webview.postMessage(message);
  }

  private trackEditor(): void {
    clearTimeout(this.mentionTimer);
    this.mentionTimer = setTimeout(() => {
      // A chat opened in a tab is itself the active editor; fall back to the file shown beside it.
      const editor = vscode.window.activeTextEditor
        ?? (this.editorMention ? undefined : vscode.window.visibleTextEditors.find((e) => e.document.uri.scheme === "file"));
      const mention = editor ? toMention(editor) : null;
      if (mention) this.editorMention = mention;
      // Focus moved to a chat tab or a diff: keep the last file while it is still open.
      else if (this.editorMention && !vscode.window.visibleTextEditors.some((e) => e.document.uri.fsPath === this.editorMention?.path)) {
        this.editorMention = null;
      }
      this.post({ type: "activeEditor", mention: this.editorMention });
    }, 120);
  }

  private async handle(m: WebviewMessage): Promise<void> {
    try {
      switch (m.type) {
        case "ready":
          this.post({ type: "connection", state: this.deps.host.connection });
          this.trackEditor();
          if (this.sessionId) {
            this.post({ type: "reset" });
            await this.attach(await this.deps.host.get(), this.sessionId);
          } else {
            await this.session();
          }
          return;
        case "send":
          return await this.send(m.text, m.mentions, m.images);
        case "cancel":
          return this.cancel();
        case "permission":
          return this.answer(m.requestId, m.optionId);
        case "setMode": {
          const id = await this.session();
          await (await this.deps.host.get()).setMode(id, m.modeId);
          return;
        }
        case "pickModel":
          return await this.pickModel();
        case "newChat":
          return await this.startFresh();
        case "history":
          return await this.pickHistory();
        case "openFile":
          return await this.openFile(m.path, m.line);
        case "openDiff":
          await this.deps.diff.open({ filePath: this.resolve(m.path), oldText: m.oldText, newText: m.newText, title: m.title });
          return;
        case "reviewPermission": {
          const pending = this.permissions.get(m.requestId);
          if (pending) await this.openReview(m.requestId, pending);
          return;
        }
        case "listFiles":
          return await this.listFiles();
        case "restart":
          return await this.deps.host.restart();
        case "setup":
          return this.deps.host.openSetup();
        case "showLogs":
          return this.deps.log.show();
        case "openSettings":
          await vscode.commands.executeCommand("workbench.action.openSettings", "hermes.path");
          return;
        case "focusChanged":
          return this.deps.onFocus(m.focused);
        default: {
          const _exhaustive: never = m;
          return _exhaustive;
        }
      }
    } catch (err) {
      const text = err instanceof Error ? err.message : String(err);
      this.deps.log.error(`${m.type}: ${text}`);
      // A dead or missing Hermes is shown by the connection state, not repeated in the transcript.
      if (this.deps.host.connection.kind !== "failed") this.post({ type: "notice", level: "error", text });
    }
  }

  /** The current session id, creating or restoring a session on first use. */
  private session(): Promise<string> {
    this.ready ??= (async () => {
      const agent = await this.deps.host.get();
      const restore = this.restoreId;
      this.restoreId = undefined;
      if (restore) {
        try {
          return await this.attach(agent, restore);
        } catch (err) {
          this.deps.log.warn(`Could not resume session ${restore}: ${err instanceof Error ? err.message : err}`);
          this.post({ type: "reset" });
        }
      }
      const created = await agent.newSession(this.cwd);
      this.bind(agent, created.sessionId, created, "");
      return created.sessionId;
    })();
    this.ready.catch(() => (this.ready = undefined));
    return this.ready;
  }

  /** Loads an existing session; Hermes replays its transcript into the (already reset) webview. */
  private async attach(agent: HermesAgent, sessionId: string, title = ""): Promise<string> {
    const owner = this.deps.owners.get(sessionId);
    if (owner && owner !== this) throw new Error(`Session ${sessionId} is already open in another Hermes view.`);
    this.deps.owners.set(sessionId, this);
    this.listen(agent, sessionId);
    try {
      const setup = await agent.loadSession(sessionId, this.cwd);
      // Hermes answers an unknown id with an empty result `{}`; a real load always reports modes.
      if (!setup?.modes) throw new Error(`Session ${sessionId} was not found.`);
      this.bind(agent, sessionId, setup, title);
      return sessionId;
    } catch (err) {
      if (this.deps.owners.get(sessionId) === this) this.deps.owners.delete(sessionId);
      agent.unlisten(sessionId, this.listener);
      throw err;
    }
  }

  private bind(agent: HermesAgent, sessionId: string, setup: SessionSetup, title: string): void {
    this.deps.owners.set(sessionId, this);
    this.listen(agent, sessionId);
    this.sessionId = sessionId;
    this.setup = setup;
    this.deps.persist(sessionId);
    this.deps.onTitle(title);
    this.post({
      type: "session", sessionId, title,
      modes: setup.modes?.availableModes ?? [], modeId: setup.modes?.currentModeId ?? "",
      model: this.currentModelName(),
    });
  }

  private readonly listener: SessionListener = {
    update: (update) => {
      if (update.sessionUpdate === "session_info_update" && update.title) this.deps.onTitle(update.title);
      this.post({ type: "update", update });
    },
    permission: (request) => this.requestPermission(request.toolCall, request.options),
  };

  private listen(agent: HermesAgent, sessionId: string): void {
    agent.listen(sessionId, this.listener);
  }

  /** Stops showing the current session (before switching or closing). */
  private async leave(): Promise<void> {
    const id = this.sessionId;
    if (!id) return;
    if (this.inflight) this.cancel();
    if (this.deps.owners.get(id) === this) this.deps.owners.delete(id);
    this.sessionId = undefined;
    this.ready = undefined;
    await this.deps.host.get().then((a) => a.unlisten(id, this.listener), () => undefined);
  }

  /** After Hermes restarts, reload this chat's session; one never prompted was not persisted, so it starts fresh. */
  private async reattach(): Promise<void> {
    this.settleAllPermissions();
    const id = this.sessionId;
    if (id && this.deps.owners.get(id) === this) this.deps.owners.delete(id);
    // A chat whose restore never got to run (Hermes was down at startup) still has it pending.
    this.restoreId = id ?? this.restoreId;
    this.sessionId = undefined;
    this.ready = undefined;
    this.post({ type: "reset" });
    await this.session().catch(() => undefined);
  }

  private currentModelName(): string {
    const models = this.setup.models;
    return models?.availableModels.find((m) => m.modelId === models.currentModelId)?.name ?? models?.currentModelId ?? "";
  }

  private resolve(p: string): string {
    return path.isAbsolute(p) ? p : path.join(this.cwd, p);
  }

  private async send(text: string, mentions: FileMention[], images: ImageAttachment[]): Promise<void> {
    const sessionId = await this.session();
    const agent = await this.deps.host.get();
    const blocks: ContentBlock[] = [{ type: "text", text }];
    for (const m of mentions) blocks.push(await this.mentionBlock(m));
    for (const img of images) blocks.push({ type: "image", data: img.data, mimeType: img.mimeType });

    this.inflight++;
    this.post({ type: "turn", running: true });
    let stopReason: Awaited<ReturnType<HermesAgent["prompt"]>>["stopReason"] | "error" = "end_turn";
    try {
      stopReason = (await agent.prompt(sessionId, blocks)).stopReason;
    } catch (err) {
      stopReason = "error";
      this.post({ type: "notice", level: "error", text: err instanceof Error ? err.message : String(err) });
    } finally {
      this.inflight = Math.max(0, this.inflight - 1);
      if (this.inflight === 0) this.post({ type: "turn", running: false, stopReason });
    }
  }

  /** Selections travel as embedded text (exactly what the user highlighted); whole files as links Hermes reads itself. */
  private async mentionBlock(m: FileMention): Promise<ContentBlock> {
    const uri = vscode.Uri.file(m.path);
    if (!m.range) return { type: "resource_link", uri: uri.toString(), name: m.label };
    const doc = await vscode.workspace.openTextDocument(uri);
    const last = Math.min(m.range.end, doc.lineCount);
    const text = doc.getText(new vscode.Range(m.range.start - 1, 0, last - 1, doc.lineAt(last - 1).text.length));
    return { type: "resource", resource: { uri: `${uri.toString()}#L${m.range.start}-${last}`, text, mimeType: "text/plain" } };
  }

  private cancel(): void {
    if (!this.sessionId) return;
    this.settleAllPermissions();
    void this.deps.host.get().then((a) => a.cancel(this.sessionId!));
  }

  private requestPermission(toolCall: ToolCallFields, options: PermissionOption[]): Promise<string | null> {
    return new Promise((resolve) => {
      const requestId = this.nextPermission++;
      const pending: PendingPermission = { resolve, toolCall, options };
      this.permissions.set(requestId, pending);
      this.post({ type: "permission", requestId, toolCall, options });
      this.deps.reveal();
      const hasDiff = toolCall.content?.some((c) => c.type === "diff");
      if (hasDiff && vscode.workspace.getConfiguration("hermes").get<boolean>("openDiffOnEditApproval", true)) {
        void this.openReview(requestId, pending);
      }
    });
  }

  private async openReview(requestId: number, pending: PendingPermission): Promise<void> {
    const diff = pending.toolCall.content?.find((c) => c.type === "diff");
    if (!diff || diff.type !== "diff") return;
    if (pending.reviewId) await this.deps.diff.settle(pending.reviewId);
    const allow = pending.options.find((o) => o.kind.startsWith("allow"));
    const reject = pending.options.find((o) => o.kind.startsWith("reject"));
    pending.reviewId = await this.deps.diff.open({
      filePath: this.resolve(diff.path),
      oldText: diff.oldText ?? null,
      newText: diff.newText,
      title: `${path.basename(diff.path)} (Hermes proposal)`,
      decide: (accepted) => this.answer(requestId, (accepted ? allow : reject)?.optionId ?? null),
    });
  }

  private answer(requestId: number, optionId: string | null): void {
    const pending = this.permissions.get(requestId);
    if (!pending) return;
    this.permissions.delete(requestId);
    if (pending.reviewId) void this.deps.diff.settle(pending.reviewId);
    this.post({ type: "permissionResolved", requestId });
    pending.resolve(optionId);
  }

  private settleAllPermissions(): void {
    for (const id of [...this.permissions.keys()]) this.answer(id, null);
  }

  private async startFresh(): Promise<void> {
    await this.leave();
    this.restoreId = undefined;
    this.deps.persist(undefined);
    this.post({ type: "reset" });
    await this.session();
  }

  private async pickModel(): Promise<void> {
    const models = this.setup.models;
    if (!models?.availableModels.length) {
      this.post({ type: "notice", level: "info", text: "Hermes did not report any switchable models. Use `hermes model` to configure providers." });
      return;
    }
    const picked = await vscode.window.showQuickPick(
      models.availableModels.map((m) => ({
        label: m.name, description: m.modelId === models.currentModelId ? "current" : undefined, detail: m.description ?? undefined, id: m.modelId,
      })),
      { title: "Hermes model for this session", placeHolder: "Search models from your configured providers", matchOnDetail: true },
    );
    if (!picked || picked.id === models.currentModelId) return;
    const sessionId = await this.session();
    await (await this.deps.host.get()).setModel(sessionId, picked.id);
    models.currentModelId = picked.id;
    this.post({ type: "model", model: this.currentModelName() });
  }

  private async pickHistory(): Promise<void> {
    const agent = await this.deps.host.get();
    const sessions = (await agent.listSessions(this.cwd)).sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""));
    if (!sessions.length) {
      void vscode.window.showInformationMessage("No earlier Hermes sessions for this workspace yet.");
      return;
    }
    const picked = await vscode.window.showQuickPick(
      sessions.map((s) => ({
        label: s.title || "Untitled session",
        description: [s.sessionId === this.sessionId ? "current" : "", relativeTime(s.updatedAt)].filter(Boolean).join(" · "),
        id: s.sessionId, title: s.title ?? "",
      })),
      { title: "Resume a Hermes session", placeHolder: "Search sessions in this workspace" },
    );
    if (!picked || picked.id === this.sessionId) return;
    const owner = this.deps.owners.get(picked.id);
    if (owner && owner !== this) return owner.reveal();
    await this.leave();
    this.post({ type: "reset" });
    this.ready = this.attach(agent, picked.id, picked.title);
    await this.ready;
  }

  private async openFile(p: string, line?: number): Promise<void> {
    const uri = vscode.Uri.file(this.resolve(p));
    const pos = line && line > 0 ? new vscode.Position(line - 1, 0) : undefined;
    await vscode.window.showTextDocument(uri, { preview: true, selection: pos && new vscode.Range(pos, pos) });
  }

  private async listFiles(): Promise<void> {
    const excludes = Object.entries(vscode.workspace.getConfiguration("search").get<Record<string, boolean>>("exclude") ?? {})
      .filter(([, on]) => on === true).map(([glob]) => glob);
    const uris = await vscode.workspace.findFiles("**/*", excludes.length ? `{${excludes.join(",")}}` : undefined, 5000);
    const files = uris.map((u) => ({ path: u.fsPath, label: vscode.workspace.asRelativePath(u, false) }));
    files.sort((a, b) => a.label.length - b.label.length || a.label.localeCompare(b.label));
    this.post({ type: "files", files });
  }

  dispose(): void {
    clearTimeout(this.mentionTimer);
    this.settleAllPermissions();
    void this.leave();
    for (const d of this.disposables) d.dispose();
  }
}

function relativeTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const seconds = (Date.now() - new Date(iso).getTime()) / 1000;
  if (!Number.isFinite(seconds)) return "";
  const units: Array<[number, string]> = [[86400 * 365, "y"], [86400 * 30, "mo"], [86400 * 7, "w"], [86400, "d"], [3600, "h"], [60, "m"]];
  for (const [size, unit] of units) if (seconds >= size) return `${Math.floor(seconds / size)}${unit} ago`;
  return "just now";
}
