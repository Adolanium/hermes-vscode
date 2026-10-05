// Newline-delimited JSON-RPC 2.0 peer, the stdio framing ACP uses.
import type { Readable, Writable } from "node:stream";

export type RequestId = number | string;

export class RpcError extends Error {
  readonly code: number;
  readonly data: unknown;

  constructor(code: number, message: string, data?: unknown) {
    super(message);
    this.code = code;
    this.data = data;
  }
}

export interface RpcHandlers {
  onNotification(method: string, params: unknown): void;
  /** Resolve with the result, or throw an RpcError to answer with an error. */
  onRequest(method: string, params: unknown, id: RequestId): Promise<unknown>;
  onProtocolError(detail: string): void;
}

interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
}

export class RpcPeer {
  private nextId = 1;
  private readonly pending = new Map<RequestId, Pending>();
  private buffer = "";
  private closedError: Error | null = null;
  private readonly output: Writable;
  private readonly handlers: RpcHandlers;

  constructor(input: Readable, output: Writable, handlers: RpcHandlers) {
    this.output = output;
    this.handlers = handlers;
    input.setEncoding("utf8");
    input.on("data", (chunk: string) => this.receive(chunk));
  }

  request<T>(method: string, params: unknown): Promise<T> {
    if (this.closedError) return Promise.reject(this.closedError);
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: (v) => resolve(v as T), reject });
      this.write({ jsonrpc: "2.0", id, method, params });
    });
  }

  notify(method: string, params: unknown): void {
    if (!this.closedError) this.write({ jsonrpc: "2.0", method, params });
  }

  /** Fails every in-flight request; later calls reject immediately. */
  close(error: Error): void {
    this.closedError = error;
    for (const p of this.pending.values()) p.reject(error);
    this.pending.clear();
  }

  private write(message: object): void {
    this.output.write(JSON.stringify(message) + "\n");
  }

  private receive(chunk: string): void {
    this.buffer += chunk;
    let newline: number;
    while ((newline = this.buffer.indexOf("\n")) >= 0) {
      const line = this.buffer.slice(0, newline).trim();
      this.buffer = this.buffer.slice(newline + 1);
      if (line) this.dispatch(line);
    }
  }

  private dispatch(line: string): void {
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      this.handlers.onProtocolError(`Unparseable line from agent: ${line.slice(0, 200)}`);
      return;
    }
    if (typeof message !== "object" || message === null) return;
    const m = message as Record<string, unknown>;
    const id = typeof m.id === "number" || typeof m.id === "string" ? m.id : undefined;

    if (typeof m.method === "string") {
      if (id === undefined) this.handlers.onNotification(m.method, m.params);
      else this.answer(id, m.method, m.params);
      return;
    }
    if (id === undefined) return;
    const pending = this.pending.get(id);
    if (!pending) return;
    this.pending.delete(id);
    if (m.error && typeof m.error === "object") {
      const e = m.error as { code?: unknown; message?: unknown; data?: unknown };
      pending.reject(new RpcError(typeof e.code === "number" ? e.code : -32603, String(e.message ?? "Unknown error"), e.data));
    } else {
      pending.resolve(m.result);
    }
  }

  private answer(id: RequestId, method: string, params: unknown): void {
    this.handlers.onRequest(method, params, id).then(
      (result) => this.write({ jsonrpc: "2.0", id, result: result ?? null }),
      (err: unknown) => {
        const e = err instanceof RpcError ? err : new RpcError(-32603, err instanceof Error ? err.message : String(err));
        this.write({ jsonrpc: "2.0", id, error: { code: e.code, message: e.message, data: e.data } });
      },
    );
  }
}
