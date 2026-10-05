// Drives an isolated VS Code instance started with --remote-debugging-port over the
// Chrome DevTools Protocol. Input goes to that window only, never the OS keyboard.
//   node scripts/cdp.mjs targets
//   node scripts/cdp.mjs shot <out.png>                 screenshot of the workbench
//   node scripts/cdp.mjs command "<palette text>"       run a command via the palette
//   node scripts/cdp.mjs keys "<text>" [Enter]          type into the focused element
//   node scripts/cdp.mjs click <x> <y>                  left click at workbench CSS pixels
//   node scripts/cdp.mjs eval <urlSubstr> "<js>"        evaluate in a target (webview frames too)
import { writeFileSync } from "node:fs";

const PORT = process.env.CDP_PORT ?? "9333";
const [cmd, ...rest] = process.argv.slice(2);

async function targets() {
  return (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
}

async function connect(target) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r, j) => ((ws.onopen = r), (ws.onerror = j)));
  let id = 0;
  const waiting = new Map();
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && waiting.has(msg.id)) {
      waiting.get(msg.id)(msg);
      waiting.delete(msg.id);
    }
  };
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve) => {
      const mid = ++id;
      waiting.set(mid, resolve);
      ws.send(JSON.stringify({ id: mid, method, params, sessionId }));
    });
  return { send, close: () => ws.close() };
}

async function workbench() {
  const t = (await targets()).find((t) => t.type === "page" && t.url.includes("workbench"));
  if (!t) throw new Error("workbench target not found");
  return connect(t);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function typeText(c, text) {
  for (const ch of text) await c.send("Input.dispatchKeyEvent", { type: "char", text: ch });
}

async function key(c, k, modifiers = 0) {
  const codes = { Enter: 13, Escape: 27, Tab: 9, ArrowDown: 40, ArrowUp: 38, Backspace: 8 };
  const base = { key: k, code: k, windowsVirtualKeyCode: codes[k] ?? k.toUpperCase().charCodeAt(0), modifiers };
  await c.send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...base });
  if (k === "Enter") await c.send("Input.dispatchKeyEvent", { type: "char", text: "\r", ...base });
  await c.send("Input.dispatchKeyEvent", { type: "keyUp", ...base });
}

if (cmd === "targets") {
  for (const t of await targets()) console.log(t.type.padEnd(8), t.id, t.url.slice(0, 160));
} else if (cmd === "shot") {
  const c = await workbench();
  const r = await c.send("Page.captureScreenshot", { format: "png" });
  writeFileSync(rest[0], Buffer.from(r.result.data, "base64"));
  console.log("saved", rest[0]);
  c.close();
} else if (cmd === "command") {
  const c = await workbench();
  await c.send("Page.bringToFront");
  await key(c, "P", 2 | 8); // Ctrl+Shift+P
  await sleep(500);
  await typeText(c, rest[0]);
  await sleep(700);
  await key(c, "Enter");
  c.close();
} else if (cmd === "keys") {
  const c = await workbench();
  await typeText(c, rest[0]);
  for (const k of rest.slice(1)) {
    const [name, mod] = k.split("+").reverse();
    await key(c, name, mod === "Shift" ? 8 : mod === "Ctrl" ? 2 : 0);
  }
  c.close();
} else if (cmd === "click") {
  const c = await workbench();
  const [x, y] = rest.map(Number);
  for (const type of ["mouseMoved", "mousePressed", "mouseReleased"])
    await c.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
  c.close();
} else if (cmd === "eval") {
  // Webview content lives in nested iframes; attach to every iframe target whose URL matches.
  const [match, js] = rest;
  const all = await targets();
  const hits = all.filter((t) => t.url.includes(match));
  if (!hits.length) throw new Error(`no target matching ${match}`);
  for (const t of hits) {
    const c = await connect(t);
    const r = await c.send("Runtime.evaluate", { expression: js, awaitPromise: true, returnByValue: true });
    console.log(t.type, t.url.slice(0, 80), "=>", JSON.stringify(r.result?.result?.value ?? r.result?.exceptionDetails?.text ?? r));
    c.close();
  }
} else {
  console.error("unknown command");
  process.exit(2);
}
