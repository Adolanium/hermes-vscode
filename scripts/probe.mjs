// Drives a real `hermes acp` process over stdio and prints every JSON-RPC frame.
// Usage: node scripts/probe.mjs "<prompt>" [--cwd DIR] [--deny] [--load SESSION_ID] [--cancel-after MS]
import { spawn, execFileSync } from "node:child_process";
import { createInterface } from "node:readline";
import path from "node:path";
import os from "node:os";

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args.splice(i, 2)[1] : undefined;
};
const deny = args.includes("--deny") && args.splice(args.indexOf("--deny"), 1);
const cwd = flag("--cwd") ?? process.cwd();
const loadId = flag("--load");
const cancelAfter = flag("--cancel-after");
const promptText = args[0];

const launcher = process.env.HERMES_LAUNCHER ?? path.join(os.homedir(), "AppData", "Local", "hermes", "bin", "hermes.cmd");
const argv = JSON.parse(execFileSync(launcher, ["--print-runtime-command", "--", "acp"], { encoding: "utf8", shell: true }));
const child = spawn(argv[0], argv.slice(1), { cwd, stdio: ["pipe", "pipe", "pipe"] });
child.stderr.on("data", (d) => process.stderr.write(`[stderr] ${d}`));

let nextId = 1;
const pending = new Map();
const send = (msg) => {
  console.log(">>", JSON.stringify(msg).slice(0, 400));
  child.stdin.write(JSON.stringify(msg) + "\n");
};
const request = (method, params) =>
  new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    send({ jsonrpc: "2.0", id, method, params });
  });

createInterface({ input: child.stdout }).on("line", (line) => {
  const msg = JSON.parse(line);
  console.log("<<", line.length > 1500 ? line.slice(0, 1500) + "…" : line);
  if (msg.method === "session/request_permission") {
    const opts = msg.params.options;
    const pick = deny ? opts.find((o) => o.kind.startsWith("reject")) : opts[0];
    send({ jsonrpc: "2.0", id: msg.id, result: { outcome: { outcome: "selected", optionId: pick.optionId } } });
  } else if (msg.id !== undefined && pending.has(msg.id)) {
    const p = pending.get(msg.id);
    pending.delete(msg.id);
    msg.error ? p.reject(msg.error) : p.resolve(msg.result);
  }
});

const init = await request("initialize", {
  protocolVersion: 1,
  clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
  clientInfo: { name: "hermes-vscode-probe", version: "0.0.0" },
});
let sessionId;
if (loadId) {
  await request("session/load", { sessionId: loadId, cwd, mcpServers: [] });
  sessionId = loadId;
} else {
  sessionId = (await request("session/new", { cwd, mcpServers: [] })).sessionId;
}
console.log("session", sessionId, "agent", JSON.stringify(init.agentInfo));
if (promptText) {
  if (cancelAfter) setTimeout(() => send({ jsonrpc: "2.0", method: "session/cancel", params: { sessionId } }), Number(cancelAfter));
  const res = await request("session/prompt", { sessionId, prompt: [{ type: "text", text: promptText }] });
  console.log("prompt result", JSON.stringify(res));
} else {
  console.log("list", JSON.stringify(await request("session/list", { cwd })).slice(0, 1500));
}
child.kill();
process.exit(0);
