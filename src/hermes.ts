// Locates the local Hermes installation and speaks ACP to `hermes acp` over stdio.
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ContentBlock, PermissionOption, SessionInfo, SessionSetup, SessionUpdate, StopReason, ToolCallFields } from "./acpTypes";
import { SESSION_UPDATE_KINDS } from "./acpTypes";
import { RpcError, RpcPeer } from "./rpc";

const IS_WINDOWS = process.platform === "win32";

export interface Launch {
  /** The `hermes` launcher the user would run in a terminal. */
  launcher: string;
  command: string;
  args: string[];
}

export class HermesNotFoundError extends Error {}

function defaultLauncherLocations(): string[] {
  const home = os.homedir();
  if (IS_WINDOWS) {
    const local = process.env.LOCALAPPDATA ?? path.join(home, "AppData", "Local");
    return [path.join(local, "hermes", "bin", "hermes.cmd"), path.join(local, "hermes", "bin", "hermes.exe")];
  }
  return [path.join(home, ".local", "bin", "hermes"), "/usr/local/bin/hermes", "/opt/homebrew/bin/hermes"];
}

function launchersOnPath(): string[] {
  const names = IS_WINDOWS ? ["hermes.cmd", "hermes.exe", "hermes.bat"] : ["hermes"];
  const dirs = (process.env.PATH ?? "").split(path.delimiter).filter(Boolean);
  return dirs.flatMap((dir) => names.map((n) => path.join(dir, n)));
}

/** The configured path wins; then the installer's default location; then PATH. */
export function findLauncher(configured: string): string {
  if (configured) {
    if (!existsSync(configured)) throw new HermesNotFoundError(`The configured hermes.path does not exist: ${configured}`);
    return configured;
  }
  const found = [...defaultLauncherLocations(), ...launchersOnPath()].find((p) => existsSync(p));
  if (!found) throw new HermesNotFoundError("Could not find the `hermes` launcher. Install Hermes Agent or set `hermes.path`.");
  return found;
}

function runLauncher(launcher: string, args: string[]): Promise<string> {
  // Batch launchers need cmd.exe; quote the whole line the same way Node's `shell: true` does.
  const [file, argv, verbatim] = IS_WINDOWS && /\.(cmd|bat)$/i.test(launcher)
    ? ["cmd.exe", ["/d", "/s", "/c", `""${launcher}" ${args.join(" ")}"`], true]
    : [launcher, args, false];
  return new Promise((resolve, reject) => {
    execFile(file, argv, { encoding: "utf8", timeout: 30_000, windowsVerbatimArguments: verbatim, windowsHide: true }, (err, stdout) =>
      err ? reject(err) : resolve(stdout),
    );
  });
}

/**
 * Asks the launcher for the exact interpreter command line (its machine-readable boundary), so the
 * agent runs as a direct child that can be stopped cleanly. Older launchers without the flag are
 * spawned as-is.
 */
export async function resolveLaunch(launcher: string): Promise<Launch> {
  try {
    const parsed: unknown = JSON.parse((await runLauncher(launcher, ["--print-runtime-command", "--", "acp"])).trim());
    if (Array.isArray(parsed) && parsed.length > 1 && parsed.every((p) => typeof p === "string")) {
      const [command, ...args] = parsed as [string, ...string[]];
      return { launcher, command, args };
    }
  } catch {
    // Fall through to the plain launcher.
  }
  return IS_WINDOWS && /\.(cmd|bat)$/i.test(launcher)
    ? { launcher, command: "cmd.exe", args: ["/d", "/c", launcher, "acp"] }
    : { launcher, command: launcher, args: ["acp"] };
}

export interface SessionListener {
  update(update: SessionUpdate): void;
  /** Resolves with the chosen option id, or null to cancel the request. */
  permission(request: { toolCall: ToolCallFields; options: PermissionOption[] }): Promise<string | null>;
}

export interface PromptResult {
  stopReason: StopReason;
}

export class HermesAgent {
  private readonly listeners = new Map<string, SessionListener>();
  private exitHandlers: Array<(message: string) => void> = [];
  private exited = false;

  private constructor(private readonly child: ChildProcess, private readonly rpc: RpcPeer, readonly version: string) {}

  static async start(launch: Launch, cwd: string, log: (line: string) => void): Promise<HermesAgent> {
    const env = { ...process.env };
    // The extension host runs with this set; inherited, it turns any Electron app Hermes launches into plain Node.
    delete env.ELECTRON_RUN_AS_NODE;
    const child = spawn(launch.command, launch.args, { cwd, env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    let agent: HermesAgent | undefined;
    const stderrTail: string[] = [];
    child.stderr!.setEncoding("utf8");
    child.stderr!.on("data", (chunk: string) => {
      for (const line of chunk.split(/\r?\n/)) {
        if (!line) continue;
        log(line);
        stderrTail.push(line);
        if (stderrTail.length > 20) stderrTail.shift();
      }
    });

    const rpc = new RpcPeer(child.stdout!, child.stdin!, {
      onNotification: (method, params) => agent?.handleNotification(method, params),
      onRequest: (method, params) => agent ? agent.handleRequest(method, params) : Promise.reject(new RpcError(-32603, "Not ready")),
      onProtocolError: log,
    });

    const exited = new Promise<never>((_, reject) => {
      const fail = (message: string) => {
        const tail = stderrTail.filter((l) => /error|traceback|exception/i.test(l)).slice(-3).join("\n");
        const error = new Error(tail ? `${message}\n${tail}` : message);
        rpc.close(error);
        if (agent) agent.handleExit(error.message);
        reject(error);
      };
      child.once("error", (err) => fail(`Could not start Hermes: ${err.message}`));
      // Windows reports a forced termination as 0xFFFFFFFF; show it signed.
      child.once("exit", (code, signal) => fail(`Hermes exited (${signal ?? `code ${code === null ? "unknown" : code | 0}`}).`));
    });
    exited.catch(() => undefined);

    const init = await Promise.race([
      rpc.request<{ agentInfo?: { version?: string } }>("initialize", {
        protocolVersion: 1,
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
        clientInfo: { name: "hermes-vscode", title: "Hermes Agent for VS Code", version: "0.1.0" },
      }),
      exited,
    ]);
    agent = new HermesAgent(child, rpc, init.agentInfo?.version ?? "unknown");
    return agent;
  }

  get alive(): boolean {
    return !this.exited;
  }

  onExit(handler: (message: string) => void): void {
    this.exitHandlers.push(handler);
  }

  listen(sessionId: string, listener: SessionListener): void {
    this.listeners.set(sessionId, listener);
  }

  unlisten(sessionId: string, listener: SessionListener): void {
    if (this.listeners.get(sessionId) === listener) this.listeners.delete(sessionId);
  }

  newSession(cwd: string): Promise<{ sessionId: string } & SessionSetup> {
    return this.rpc.request("session/new", { cwd, mcpServers: [] });
  }

  /** Hermes replays the transcript as session/update notifications before this resolves. */
  loadSession(sessionId: string, cwd: string): Promise<SessionSetup | null> {
    return this.rpc.request("session/load", { sessionId, cwd, mcpServers: [] });
  }

  async listSessions(cwd: string): Promise<SessionInfo[]> {
    const sessions: SessionInfo[] = [];
    let cursor: string | null | undefined;
    do {
      const page = await this.rpc.request<{ sessions: SessionInfo[]; nextCursor?: string | null }>("session/list", { cwd, cursor });
      sessions.push(...page.sessions);
      cursor = page.nextCursor;
    } while (cursor);
    return sessions;
  }

  prompt(sessionId: string, prompt: ContentBlock[]): Promise<PromptResult> {
    return this.rpc.request("session/prompt", { sessionId, prompt });
  }

  cancel(sessionId: string): void {
    this.rpc.notify("session/cancel", { sessionId });
  }

  setMode(sessionId: string, modeId: string): Promise<unknown> {
    return this.rpc.request("session/set_mode", { sessionId, modeId });
  }

  setModel(sessionId: string, modelId: string): Promise<unknown> {
    return this.rpc.request("session/set_model", { sessionId, modelId });
  }

  dispose(): void {
    if (this.exited) return;
    this.exited = true;
    this.rpc.close(new Error("Hermes was stopped."));
    if (IS_WINDOWS && this.child.pid) {
      // Take down tool subprocesses (terminals, browsers) with the agent.
      spawn("taskkill", ["/pid", String(this.child.pid), "/T", "/F"], { windowsHide: true }).on("error", () => this.child.kill());
    } else {
      this.child.kill();
    }
  }

  private handleExit(message: string): void {
    if (this.exited) return;
    this.exited = true;
    for (const h of this.exitHandlers) h(message);
  }

  private handleNotification(method: string, params: unknown): void {
    if (method !== "session/update" || !isRecord(params) || typeof params.sessionId !== "string") return;
    const update = params.update;
    if (!isRecord(update) || typeof update.sessionUpdate !== "string" || !SESSION_UPDATE_KINDS.has(update.sessionUpdate)) return;
    // The discriminant is checked; the remaining shape is Hermes' pydantic-generated ACP schema.
    this.listeners.get(params.sessionId)?.update(update as unknown as SessionUpdate);
  }

  private async handleRequest(method: string, params: unknown): Promise<unknown> {
    if (method !== "session/request_permission") throw new RpcError(-32601, `Method not supported by this client: ${method}`);
    if (!isRecord(params) || typeof params.sessionId !== "string" || !Array.isArray(params.options) || !isRecord(params.toolCall)) {
      throw new RpcError(-32602, "Malformed permission request");
    }
    const listener = this.listeners.get(params.sessionId);
    const optionId = listener
      ? await listener.permission({ toolCall: params.toolCall as unknown as ToolCallFields, options: params.options as PermissionOption[] })
      : null;
    return { outcome: optionId === null ? { outcome: "cancelled" } : { outcome: "selected", optionId } };
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
