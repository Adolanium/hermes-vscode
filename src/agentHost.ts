// Owns the single `hermes acp` process shared by every chat view. ACP multiplexes sessions,
// so one process serves the sidebar and all editor tabs.
import * as vscode from "vscode";
import { findLauncher, HermesAgent, HermesNotFoundError, resolveLaunch } from "./hermes";
import type { ConnectionState } from "./protocol";

export class AgentHost implements vscode.Disposable {
  private agent: Promise<HermesAgent> | undefined;
  private launcher: string | undefined;
  private state: ConnectionState = { kind: "starting" };
  private readonly stateEmitter = new vscode.EventEmitter<ConnectionState>();
  /** Fires when a fresh process is ready after a restart or crash, so chats can reattach. */
  private readonly restartEmitter = new vscode.EventEmitter<HermesAgent>();
  readonly onState = this.stateEmitter.event;
  readonly onRestart = this.restartEmitter.event;

  constructor(private readonly log: vscode.LogOutputChannel) {}

  get connection(): ConnectionState {
    return this.state;
  }

  /** The running agent, starting it on first use. Rejects if Hermes cannot be started. */
  get(): Promise<HermesAgent> {
    this.agent ??= this.start();
    return this.agent;
  }

  async restart(): Promise<void> {
    const previous = this.agent;
    this.agent = undefined;
    previous?.then((a) => a.dispose(), () => undefined);
    const agent = await this.get();
    this.restartEmitter.fire(agent);
  }

  /** Opens a terminal running Hermes' own interactive model/provider setup. */
  openSetup(): void {
    const launcher = this.launcher ?? "hermes";
    const [shellPath, shellArgs] = process.platform === "win32" ? ["cmd.exe", ["/d", "/c", launcher, "model"]] : [launcher, ["model"]];
    vscode.window.createTerminal({ name: "Hermes setup", shellPath, shellArgs }).show();
  }

  private setState(state: ConnectionState): void {
    this.state = state;
    this.stateEmitter.fire(state);
  }

  private async start(): Promise<HermesAgent> {
    this.setState({ kind: "starting" });
    this.launcher = undefined;
    try {
      this.launcher = findLauncher(vscode.workspace.getConfiguration("hermes").get<string>("path", "").trim());
      const launch = await resolveLaunch(this.launcher);
      this.log.info(`Starting ${launch.command} ${launch.args.at(-1)} (launcher ${this.launcher})`);
      const cwd = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? process.cwd();
      const agent = await HermesAgent.start(launch, cwd, (line) => this.log.info(line));
      this.log.info(`Connected to Hermes ${agent.version}`);
      agent.onExit((message) => {
        this.log.error(message);
        if (this.agent) {
          this.agent = undefined;
          this.setState({ kind: "failed", message, fix: null });
        }
      });
      this.setState({ kind: "ready" });
      return agent;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.log.error(message);
      this.agent = undefined;
      this.setState({ kind: "failed", message, fix: err instanceof HermesNotFoundError ? "settings" : "setup" });
      throw err;
    }
  }

  dispose(): void {
    const agent = this.agent;
    this.agent = undefined;
    agent?.then((a) => a.dispose(), () => undefined);
    this.stateEmitter.dispose();
    this.restartEmitter.dispose();
  }
}
