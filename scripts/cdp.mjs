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
} else if (cmd === "size") {
  // node scripts/cdp.mjs size <width> <height>   resize the window (outer size) for consistent screenshots
  const page = (await targets()).find((t) => t.type === "page" && t.url.includes("workbench"));
  const version = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json();
  const c = await connect(version);
  const { result } = await c.send("Browser.getWindowForTarget", { targetId: page.id });
  await c.send("Browser.setWindowBounds", { windowId: result.windowId, bounds: { windowState: "normal" } });
  await c.send("Browser.setWindowBounds", { windowId: result.windowId, bounds: { width: Number(rest[0]), height: Number(rest[1]) } });
  c.close();
} else if (cmd === "shot") {
  // node scripts/cdp.mjs shot <out.png> [x y width height]   optional clip in CSS pixels, captured at 2x
  const c = await workbench();
  const [x, y, width, height] = rest.slice(1).map(Number);
  const clip = width ? { x, y, width, height, scale: 2 } : undefined;
  const r = await c.send("Page.captureScreenshot", { format: "png", clip, captureBeyondViewport: false });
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
} else if (cmd === "drag") {
  // node scripts/cdp.mjs drag <x1> <y1> <x2> <y2>   e.g. drag a view sash to resize the sidebar
  const c = await workbench();
  const [x1, y1, x2, y2] = rest.map(Number);
  await c.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: x1, y: y1 });
  await c.send("Input.dispatchMouseEvent", { type: "mousePressed", x: x1, y: y1, button: "left", clickCount: 1 });
  for (let i = 1; i <= 10; i++) {
    await c.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: x1 + ((x2 - x1) * i) / 10, y: y1 + ((y2 - y1) * i) / 10, button: "left", buttons: 1 });
  }
  await c.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: x2, y: y2, button: "left", clickCount: 1 });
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
