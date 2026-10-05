import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import { RpcError, RpcPeer, type RpcHandlers } from "../src/rpc.ts";

function harness(overrides: Partial<RpcHandlers> = {}) {
  const fromAgent = new PassThrough();
  const toAgent = new PassThrough();
  const sent: unknown[] = [];
  toAgent.setEncoding("utf8");
  toAgent.on("data", (chunk: string) => chunk.split("\n").filter(Boolean).forEach((l) => sent.push(JSON.parse(l))));
  const notifications: Array<[string, unknown]> = [];
  const peer = new RpcPeer(fromAgent, toAgent, {
    onNotification: (method, params) => notifications.push([method, params]),
    onRequest: async () => null,
    onProtocolError: () => undefined,
    ...overrides,
  });
  const tick = () => new Promise((r) => setImmediate(r));
  return { peer, fromAgent, sent, notifications, tick };
}

test("answers agent requests whose id is 0", async () => {
  const { fromAgent, sent, tick } = harness({ onRequest: async (method) => ({ echoed: method }) });
  fromAgent.write(JSON.stringify({ jsonrpc: "2.0", id: 0, method: "session/request_permission", params: {} }) + "\n");
  await tick();
  await tick();
  assert.deepEqual(sent, [{ jsonrpc: "2.0", id: 0, result: { echoed: "session/request_permission" } }]);
});

test("reassembles messages split across chunks and splits batched lines", async () => {
  const { fromAgent, notifications, tick } = harness();
  const a = JSON.stringify({ jsonrpc: "2.0", method: "session/update", params: { n: 1 } });
  const b = JSON.stringify({ jsonrpc: "2.0", method: "session/update", params: { n: 2 } });
  fromAgent.write(a.slice(0, 10));
  fromAgent.write(a.slice(10) + "\n" + b + "\n");
  await tick();
  assert.deepEqual(notifications.map(([, p]) => p), [{ n: 1 }, { n: 2 }]);
});

test("resolves results and rejects errors by request id", async () => {
  const { peer, fromAgent, sent, tick } = harness();
  const ok = peer.request("initialize", {});
  const bad = peer.request("session/load", {});
  await tick();
  const [first, second] = sent as Array<{ id: number }>;
  fromAgent.write(JSON.stringify({ jsonrpc: "2.0", id: second!.id, error: { code: -32602, message: "no such session" } }) + "\n");
  fromAgent.write(JSON.stringify({ jsonrpc: "2.0", id: first!.id, result: { protocolVersion: 1 } }) + "\n");
  assert.deepEqual(await ok, { protocolVersion: 1 });
  await assert.rejects(bad, (e: unknown) => e instanceof RpcError && e.code === -32602 && e.message === "no such session");
});

test("close fails in-flight and later requests", async () => {
  const { peer } = harness();
  const pending = peer.request("session/prompt", {});
  peer.close(new Error("Hermes exited"));
  await assert.rejects(pending, /Hermes exited/);
  await assert.rejects(peer.request("session/new", {}), /Hermes exited/);
});

test("handler errors become JSON-RPC error responses", async () => {
  const { fromAgent, sent, tick } = harness({ onRequest: async () => { throw new RpcError(-32601, "unsupported"); } });
  fromAgent.write(JSON.stringify({ jsonrpc: "2.0", id: 7, method: "fs/read_text_file", params: {} }) + "\n");
  await tick();
  await tick();
  assert.deepEqual(sent, [{ jsonrpc: "2.0", id: 7, error: { code: -32601, message: "unsupported" } }]);
});
