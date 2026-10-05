// Shows Hermes' proposed file contents in VS Code's diff editor. A diff opened for a pending edit
// approval carries a decision callback that the editor-title Accept/Reject buttons resolve.
import path from "node:path";
import * as vscode from "vscode";

const ORIGINAL = "hermes-original";
const PROPOSED = "hermes-proposed";

interface Entry {
  original: string;
  proposed: string;
  decide?: (accepted: boolean) => void;
}

export class DiffReview implements vscode.Disposable {
  private readonly entries = new Map<string, Entry>();
  private nextId = 1;
  private readonly disposables: vscode.Disposable[] = [];

  constructor() {
    const provider = (pick: (e: Entry) => string): vscode.TextDocumentContentProvider => ({
      provideTextDocumentContent: (uri) => {
        const entry = this.entries.get(uri.query);
        return entry ? pick(entry) : "";
      },
    });
    this.disposables.push(
      vscode.workspace.registerTextDocumentContentProvider(ORIGINAL, provider((e) => e.original)),
      vscode.workspace.registerTextDocumentContentProvider(PROPOSED, provider((e) => e.proposed)),
      vscode.window.onDidChangeActiveTextEditor(() => this.syncContext()),
      vscode.commands.registerCommand("hermes.acceptEdit", () => this.decideActive(true)),
      vscode.commands.registerCommand("hermes.rejectEdit", () => this.decideActive(false)),
    );
  }

  /** Opens a read-only diff. With `decide`, the diff is a review whose buttons answer the approval. */
  async open(args: { filePath: string; oldText: string | null; newText: string; title: string; decide?: (accepted: boolean) => void }): Promise<string> {
    const id = String(this.nextId++);
    this.entries.set(id, { original: args.oldText ?? "", proposed: args.newText, decide: args.decide });
    // Keep the real file name in the URI path so the diff gets the right language mode.
    const name = `/${path.basename(args.filePath) || "file"}`;
    const left = vscode.Uri.from({ scheme: ORIGINAL, path: name, query: id });
    const right = vscode.Uri.from({ scheme: PROPOSED, path: name, query: id });
    // Open beside the code, not over a chat that lives in an editor tab.
    const viewColumn = vscode.window.visibleTextEditors.find((e) => e.document.uri.scheme === "file")?.viewColumn;
    await vscode.commands.executeCommand("vscode.diff", left, right, args.title, { preview: true, preserveFocus: !!args.decide, viewColumn });
    this.syncContext();
    return id;
  }

  /** Ends a review that was answered elsewhere (in the chat) and closes its tab. */
  async settle(id: string): Promise<void> {
    const entry = this.entries.get(id);
    if (!entry) return;
    entry.decide = undefined;
    const tabs = vscode.window.tabGroups.all.flatMap((g) => g.tabs).filter(
      (t) => t.input instanceof vscode.TabInputTextDiff && t.input.modified.scheme === PROPOSED && t.input.modified.query === id,
    );
    if (tabs.length) await vscode.window.tabGroups.close(tabs);
    this.entries.delete(id);
    this.syncContext();
  }

  private activeId(): string | undefined {
    const uri = vscode.window.activeTextEditor?.document.uri;
    return uri?.scheme === PROPOSED ? uri.query : undefined;
  }

  private decideActive(accepted: boolean): void {
    const id = this.activeId();
    const decide = id ? this.entries.get(id)?.decide : undefined;
    if (!id || !decide) return;
    void this.settle(id);
    decide(accepted);
  }

  private syncContext(): void {
    const id = this.activeId();
    void vscode.commands.executeCommand("setContext", "hermes.reviewingEdit", !!(id && this.entries.get(id)?.decide));
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
