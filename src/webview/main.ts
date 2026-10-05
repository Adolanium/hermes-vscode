import type { AvailableCommand, SessionMode } from "../acpTypes";
import type { ConnectionState, FileMention, HostMessage, ImageAttachment, WebviewMessage } from "../protocol";
import { h, icon } from "./dom";
import { permissionView, renderItem, type Actions, type PermissionView } from "./render";
import { Timeline, type DiffContent } from "./timeline";

interface VsCodeApi {
  postMessage(message: WebviewMessage): void;
  getState(): unknown;
  setState(state: unknown): void;
}
declare function acquireVsCodeApi(): VsCodeApi;
const vscode = acquireVsCodeApi();
const post = (m: WebviewMessage) => vscode.postMessage(m);

// ---- State ---------------------------------------------------------------

const timeline = new Timeline();
const state = {
  connection: { kind: "starting" } as ConnectionState,
  hasSession: false,
  modes: [] as SessionMode[],
  modeId: "",
  model: "",
  commands: [] as AvailableCommand[],
  usage: null as { used: number; size: number } | null,
  running: false,
  runStarted: 0,
  permissions: [] as PermissionView[],
  editorMention: null as FileMention | null,
  includeEditor: true,
  attachments: [] as FileMention[],
  images: [] as Array<ImageAttachment & { url: string }>,
  files: null as FileMention[] | null,
  sent: [] as string[],
  recall: -1,
};

const actions: Actions = {
  openFile: (path, line) => post({ type: "openFile", path, line }),
  openDiff: (diff: DiffContent, title) => post({ type: "openDiff", path: diff.path, oldText: diff.oldText ?? null, newText: diff.newText, title }),
  rerender: (id) => schedule(id),
};

// ---- Skeleton --------------------------------------------------------------

const transcript = h("div", { class: "transcript", role: "log", "aria-live": "polite" });
const working = h("div", { class: "working", hidden: true });
const empty = h("div", { class: "empty" });
const scroller = h("main", { class: "scroller" }, empty, transcript, working);
const permissionSlot = h("div", { class: "permission-slot" });
const popover = h("div", { class: "popover", hidden: true, role: "listbox" });
const chips = h("div", { class: "chips" });
const input = h("textarea", { class: "input", rows: 1, placeholder: "Ask Hermes to build, fix, or explain…", "aria-label": "Message Hermes", spellcheck: "true" });
const modeBtn = h("button", { class: "chip-btn mode", title: "Approval mode (Shift+Tab)" });
const editorChip = h("button", { class: "chip-btn editor-chip", hidden: true });
const usageEl = h("span", { class: "usage", hidden: true });
const modelBtn = h("button", { class: "chip-btn model", title: "Change model for this session" });
const sendBtn = h("button", { class: "send", "aria-label": "Send" });
const composer = h("div", { class: "composer" }, popover, chips, input,
  h("div", { class: "toolbar" }, modeBtn, editorChip, h("span", { class: "spacer" }), usageEl, modelBtn, sendBtn));
const banner = h("div", { class: "banner", role: "alert", hidden: true });
const dock = h("footer", { class: "dock" }, banner, permissionSlot, composer);
document.getElementById("app")!.append(scroller, dock);

// ---- Transcript rendering ------------------------------------------------

const elements = new Map<string, HTMLElement>();
let stickToBottom = true;
scroller.addEventListener("scroll", () => {
  stickToBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 40;
});

function scrollDown(): void {
  if (stickToBottom) scroller.scrollTop = scroller.scrollHeight;
}

const dirty = new Set<string>();
let frame = 0;
/** Coalesces streaming updates into one DOM pass per animation frame. */
function schedule(id: string): void {
  dirty.add(id);
  frame ||= requestAnimationFrame(flush);
}

let renderedLastId: string | undefined;

function flush(): void {
  frame = 0;
  const lastId = timeline.items.at(-1)?.id;
  // The previous tail may show live state ("Thinking") that ends once something follows it.
  if (renderedLastId && renderedLastId !== lastId) dirty.add(renderedLastId);
  renderedLastId = lastId;
  const indexOf = new Map(timeline.items.map((item, i) => [item.id, i]));
  const ids = [...dirty].sort((a, b) => (indexOf.get(a) ?? -1) - (indexOf.get(b) ?? -1));
  for (const id of ids) {
    const index = indexOf.get(id);
    const item = index === undefined ? undefined : timeline.items[index];
    const old = elements.get(id);
    if (!item || index === undefined) {
      old?.remove();
      elements.delete(id);
      continue;
    }
    // Keep a user-opened thought open across re-renders.
    const wasOpen = old instanceof HTMLDetailsElement && old.open;
    const el = renderItem(item, actions, state.running && id === lastId);
    if (wasOpen && el instanceof HTMLDetailsElement) el.open = true;
    elements.set(id, el);
    old?.remove();
    // Place by timeline order; this also moves a queued prompt to the end once Hermes picks it up.
    const next = timeline.items[index + 1];
    const nextEl = next ? elements.get(next.id) : undefined;
    if (nextEl?.isConnected) nextEl.before(el);
    else transcript.append(el);
  }
  dirty.clear();
  renderChrome();
  scrollDown();
}

function resetTranscript(): void {
  timeline.clear();
  elements.clear();
  renderedLastId = undefined;
  transcript.replaceChildren();
  state.permissions = [];
  state.usage = null;
  stickToBottom = true;
  renderPermission();
  renderChrome();
}

// ---- Chrome: header, empty state, working line, composer toolbar --------------

let tick: number | undefined;

function renderChrome(): void {
  renderEmpty();

  // Mid-conversation the empty-state card is not visible, so a lost connection shows here.
  const c = state.connection;
  banner.hidden = !(c.kind === "failed" && timeline.items.length > 0);
  if (c.kind === "failed" && !banner.hidden) {
    banner.replaceChildren(icon("error"), h("span", { class: "banner-text", title: c.message }, c.message.split("\n")[0]!),
      h("button", { class: "btn primary", onclick: () => post({ type: "restart" }) }, icon("refresh"), "Reconnect"),
      h("button", { class: "icon-btn", title: "Show logs", "aria-label": "Show logs", onclick: () => post({ type: "showLogs" }) }, icon("output")));
  }

  working.hidden = !state.running || state.permissions.length > 0;
  if (state.running && !tick) tick = window.setInterval(renderWorking, 1000);
  if (!state.running && tick) {
    clearInterval(tick);
    tick = undefined;
  }
  renderWorking();

  const mode = state.modes.find((m) => m.id === state.modeId);
  modeBtn.hidden = !mode;
  modeBtn.dataset.mode = state.modeId;
  modeBtn.replaceChildren(icon(MODE_ICONS[state.modeId] ?? "shield"), h("span", {}, mode?.name ?? ""));

  const shortModel = state.model.split(" · ").pop()?.split("/").pop() ?? "";
  modelBtn.hidden = !shortModel;
  modelBtn.replaceChildren(h("span", {}, shortModel), icon("chevron-down", "small"));
  modelBtn.title = `Model: ${state.model} — click to change`;

  if (state.usage && state.usage.size > 0 && state.usage.used > 0) {
    const pct = Math.max(1, Math.round((state.usage.used / state.usage.size) * 100));
    usageEl.hidden = false;
    usageEl.textContent = `${pct}% context`;
    usageEl.title = `${formatTokens(state.usage.used)} of ${formatTokens(state.usage.size)} tokens in context`;
    usageEl.classList.toggle("warn", pct >= 80);
  } else usageEl.hidden = true;

  const m = state.editorMention;
  editorChip.hidden = !m;
  if (m) {
    const label = m.range ? `${m.label.split("/").pop()}:${m.range.start}${m.range.end !== m.range.start ? `-${m.range.end}` : ""}` : m.label.split("/").pop()!;
    editorChip.replaceChildren(icon(state.includeEditor ? (m.range ? "selection" : "file") : "eye-closed"), h("span", {}, label));
    editorChip.classList.toggle("off", !state.includeEditor);
    editorChip.title = state.includeEditor
      ? `${m.range ? "Selection from" : "Current file"} ${m.label} will be attached. Click to leave it out.`
      : `${m.label} will not be attached. Click to include it.`;
  }
  renderSend();
}

const MODE_ICONS: Record<string, string> = { default: "shield", accept_edits: "edit", dont_ask: "zap" };

function renderWorking(): void {
  if (working.hidden) return;
  const secs = Math.floor((Date.now() - state.runStarted) / 1000);
  const elapsed = secs >= 60 ? `${Math.floor(secs / 60)}m ${secs % 60}s` : `${secs}s`;
  working.replaceChildren(h("span", { class: "pulse", "aria-hidden": "true" }), h("span", { class: "working-label" }, "Working"),
    h("span", { class: "muted" }, ` · ${elapsed}`), h("span", { class: "spacer" }), h("span", { class: "hint" }, h("kbd", {}, "Esc"), " to stop"));
}

function renderEmpty(): void {
  const showEmpty = timeline.items.length === 0;
  empty.hidden = !showEmpty;
  if (!showEmpty) return;
  const c = state.connection;
  if (c.kind === "failed") {
    empty.replaceChildren(h("div", { class: "empty-card error", role: "alert" },
      h("div", { class: "empty-title" }, icon("error"), "Hermes is not running"),
      h("pre", { class: "error-detail" }, c.message),
      h("div", { class: "empty-actions" },
        h("button", { class: "btn primary", onclick: () => post({ type: "restart" }) }, icon("refresh"), "Try again"),
        c.fix === "setup" ? h("button", { class: "btn", onclick: () => post({ type: "setup" }) }, icon("terminal"), "Run Hermes setup") : null,
        c.fix === "settings" ? h("button", { class: "btn", onclick: () => post({ type: "openSettings" }) }, icon("settings-gear"), "Set Hermes path") : null,
        h("button", { class: "btn", onclick: () => post({ type: "showLogs" }) }, icon("output"), "Show logs"))));
    return;
  }
  const starting = c.kind === "starting" || !state.hasSession;
  empty.replaceChildren(
    h("div", { class: "mark", "aria-hidden": "true" }),
    h("h1", {}, "Hermes Agent"),
    h("p", { class: "lede" }, starting
      ? "Connecting to your local Hermes…"
      : "Ask about this workspace or describe a change. Hermes reads, edits, and runs commands here, and asks before risky steps."),
    starting ? h("div", { class: "loading-bar", role: "progressbar", "aria-label": "Starting Hermes" }) : h("ul", { class: "tips" },
      h("li", {}, h("kbd", {}, "@"), "attach files"),
      h("li", {}, h("kbd", {}, "/"), "Hermes commands"),
      h("li", {}, h("kbd", {}, "Shift"), h("kbd", {}, "Tab"), "approval mode"),
      h("li", {}, h("kbd", {}, "Alt"), h("kbd", {}, "K"), "send selection from editor")));
}

function formatTokens(n: number): string {
  return n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n);
}

function renderSend(): void {
  const hasText = input.value.trim().length > 0 || state.images.length > 0;
  const stop = state.running && !hasText;
  sendBtn.replaceChildren(icon(stop ? "debug-stop" : "arrow-up"));
  sendBtn.classList.toggle("stop", stop);
  sendBtn.setAttribute("aria-label", stop ? "Stop Hermes" : state.running ? "Send (Hermes will steer or queue it)" : "Send");
  sendBtn.title = sendBtn.getAttribute("aria-label")!;
  sendBtn.disabled = !stop && (!hasText || state.connection.kind === "failed");
}

function renderChips(): void {
  chips.replaceChildren(
    ...state.attachments.map((m, i) => h("span", { class: "chip", title: m.path }, icon(m.range ? "selection" : "file"),
      h("span", {}, m.range ? `${m.label}:${m.range.start}-${m.range.end}` : m.label),
      h("button", { class: "chip-x", "aria-label": `Remove ${m.label}`, onclick: () => { state.attachments.splice(i, 1); renderChips(); } }, icon("close")))),
    ...state.images.map((img, i) => h("span", { class: "chip image" }, h("img", { src: img.url, alt: "Pasted image" }),
      h("button", { class: "chip-x", "aria-label": "Remove image", onclick: () => { state.images.splice(i, 1); renderChips(); renderSend(); } }, icon("close")))));
  chips.hidden = !chips.childElementCount;
}

// ---- Permissions -------------------------------------------------------

function renderPermission(): void {
  const p = state.permissions[0];
  composer.classList.toggle("dimmed", !!p);
  if (!p) {
    permissionSlot.replaceChildren();
    return;
  }
  const card = permissionView(p, {
    ...actions,
    choose: (optionId) => post({ type: "permission", requestId: p.requestId, optionId }),
    review: () => post({ type: "reviewPermission", requestId: p.requestId }),
  });
  card.addEventListener("keydown", (ev) => {
    const n = Number(ev.key);
    if (n >= 1 && n <= p.options.length) {
      ev.preventDefault();
      post({ type: "permission", requestId: p.requestId, optionId: p.options[n - 1]!.optionId });
    } else if (ev.key === "Escape") {
      ev.preventDefault();
      deny(p);
    }
  });
  permissionSlot.replaceChildren(card);
  if (document.hasFocus()) card.querySelector<HTMLButtonElement>(".perm-option")?.focus();
}

function deny(p: PermissionView): void {
  post({ type: "permission", requestId: p.requestId, optionId: p.options.find((o) => o.kind === "reject_once")?.optionId ?? null });
}

// ---- Composer: input, menus, sending -------------------------------------

type MenuItem = { label: string; detail?: string; icon: string; pick: () => void };
let menu: { items: MenuItem[]; index: number } | null = null;

function openMenu(items: MenuItem[]): void {
  if (!items.length) return closeMenu();
  menu = { items, index: Math.min(menu?.index ?? 0, items.length - 1) };
  popover.hidden = false;
  popover.dataset.kind = "";
  popover.replaceChildren(...items.map((item, i) =>
    h("div", { class: `menu-item${i === menu!.index ? " active" : ""}`, role: "option", "aria-selected": String(i === menu!.index),
      onmousedown: (ev) => { ev.preventDefault(); item.pick(); } },
      icon(item.icon), h("span", { class: "menu-label" }, item.label), item.detail ? h("span", { class: "menu-detail" }, item.detail) : null)));
  popover.querySelector(".active")?.scrollIntoView({ block: "nearest" });
}

function closeMenu(): void {
  menu = null;
  popover.hidden = true;
  popover.replaceChildren();
}

/** The `@query` or leading `/command` the caret is in, if any. */
function trigger(): { kind: "@" | "/"; query: string; start: number } | null {
  const before = input.value.slice(0, input.selectionStart);
  const at = before.match(/(?:^|\s)@([^\s@]*)$/);
  if (at) return { kind: "@", query: at[1]!, start: before.length - at[1]!.length - 1 };
  const slash = before.match(/^\/(\S*)$/);
  if (slash) return { kind: "/", query: slash[1]!, start: 0 };
  return null;
}

function fuzzyScore(label: string, query: string): number {
  if (!query) return 1;
  const l = label.toLowerCase();
  const q = query.toLowerCase();
  const base = l.split("/").pop()!;
  if (base.startsWith(q)) return 3;
  if (l.includes(q)) return 2;
  let i = 0;
  for (const ch of l) if (ch === q[i]) i++;
  return i === q.length ? 1 : 0;
}

function updateMenu(): void {
  const t = trigger();
  if (!t) return closeMenu();
  const replace = (text: string) => {
    let end = input.selectionStart;
    // Dropping "@query" between two spaces would leave a double space.
    if (!text && input.value[t.start - 1] === " " && input.value[end] === " ") end++;
    input.value = input.value.slice(0, t.start) + text + input.value.slice(end);
    input.selectionStart = input.selectionEnd = t.start + text.length;
    autosize();
  };
  if (t.kind === "/") {
    openMenu(state.commands.filter((c) => c.name.startsWith(t.query.toLowerCase())).map((c) => ({
      label: `/${c.name}`, detail: c.input?.hint ? `${c.description} — ${c.input.hint}` : c.description, icon: "symbol-event",
      pick: () => { replace(`/${c.name} `); closeMenu(); },
    })));
    return;
  }
  if (!state.files) {
    post({ type: "listFiles" });
    state.files = [];
    return;
  }
  const scored = state.files.map((f) => ({ f, s: fuzzyScore(f.label, t.query) })).filter((x) => x.s > 0);
  scored.sort((a, b) => b.s - a.s);
  openMenu(scored.slice(0, 30).map(({ f }) => {
    const name = f.label.split("/").pop()!;
    const dir = f.label.slice(0, -name.length).replace(/\/$/, "");
    return {
      label: name, detail: dir, icon: "file",
      pick: () => {
        replace("");
        if (!state.attachments.some((a) => a.path === f.path && !a.range)) state.attachments.push(f);
        renderChips();
        closeMenu();
      },
    };
  }));
}

function autosize(): void {
  input.style.height = "auto";
  input.style.height = `${Math.min(input.scrollHeight, window.innerHeight * 0.4)}px`;
  renderSend();
}

function cycleMode(): void {
  if (!state.modes.length) return;
  const i = state.modes.findIndex((m) => m.id === state.modeId);
  setMode(state.modes[(i + 1) % state.modes.length]!.id);
}

function setMode(id: string): void {
  state.modeId = id;
  post({ type: "setMode", modeId: id });
  renderChrome();
}

function send(): void {
  const text = input.value.trim();
  if ((!text && !state.images.length) || state.connection.kind === "failed") return;
  const mentions = [...state.attachments];
  const m = state.editorMention;
  if (m && state.includeEditor && !mentions.some((a) => a.path === m.path && JSON.stringify(a.range) === JSON.stringify(m.range))) {
    mentions.push(m);
  }
  const images = state.images.map(({ mimeType, data }) => ({ mimeType, data }));
  post({ type: "send", text, mentions, images });
  const labels = [...mentions.map((a) => (a.range ? `${a.label}:${a.range.start}-${a.range.end}` : a.label)), ...images.map(() => "image")];
  const item = timeline.addUser(text, labels, state.running);
  state.sent.push(text);
  state.recall = -1;
  input.value = "";
  state.attachments = [];
  state.images = [];
  renderChips();
  autosize();
  stickToBottom = true;
  schedule(item.id);
}

input.addEventListener("input", () => {
  autosize();
  updateMenu();
});
input.addEventListener("click", updateMenu);
input.addEventListener("blur", (ev) => {
  if (!composer.contains(ev.relatedTarget as Node | null)) closeMenu();
});
input.addEventListener("keydown", (ev) => {
  if (menu) {
    if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
      ev.preventDefault();
      menu.index = (menu.index + (ev.key === "ArrowDown" ? 1 : -1) + menu.items.length) % menu.items.length;
      openMenu(menu.items);
      return;
    }
    if (ev.key === "Enter" || ev.key === "Tab") {
      ev.preventDefault();
      menu.items[menu.index]?.pick();
      return;
    }
    if (ev.key === "Escape") {
      ev.preventDefault();
      closeMenu();
      return;
    }
  }
  if (ev.key === "Enter" && !ev.shiftKey && !ev.isComposing) {
    ev.preventDefault();
    send();
  } else if (ev.key === "Tab" && ev.shiftKey) {
    ev.preventDefault();
    cycleMode();
  } else if (ev.key === "Escape") {
    const p = state.permissions[0];
    if (p) deny(p);
    else if (state.running) post({ type: "cancel" });
  } else if (ev.key === "ArrowUp" && (input.value === "" || state.recall >= 0) && state.sent.length && input.selectionStart === 0) {
    ev.preventDefault();
    state.recall = state.recall < 0 ? state.sent.length - 1 : Math.max(0, state.recall - 1);
    input.value = state.sent[state.recall]!;
    autosize();
  } else if (ev.key === "ArrowDown" && state.recall >= 0 && input.selectionStart === input.value.length) {
    ev.preventDefault();
    state.recall++;
    input.value = state.recall < state.sent.length ? state.sent[state.recall]! : "";
    if (state.recall >= state.sent.length) state.recall = -1;
    autosize();
  }
});

input.addEventListener("paste", (ev) => {
  const files = [...(ev.clipboardData?.files ?? [])].filter((f) => f.type.startsWith("image/"));
  if (!files.length) return;
  ev.preventDefault();
  for (const file of files) {
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result);
      state.images.push({ mimeType: file.type, data: url.slice(url.indexOf(",") + 1), url });
      renderChips();
      renderSend();
    };
    reader.readAsDataURL(file);
  }
});

sendBtn.addEventListener("click", () => {
  if (sendBtn.classList.contains("stop")) post({ type: "cancel" });
  else send();
  input.focus();
});
modelBtn.addEventListener("click", () => post({ type: "pickModel" }));
editorChip.addEventListener("click", () => {
  state.includeEditor = !state.includeEditor;
  renderChrome();
});
modeBtn.addEventListener("click", () => {
  if (menu && popover.dataset.kind === "mode") return closeMenu();
  openMenu(state.modes.map((m) => ({
    label: m.name, detail: m.description ?? undefined, icon: m.id === state.modeId ? "check" : MODE_ICONS[m.id] ?? "shield",
    pick: () => { setMode(m.id); closeMenu(); input.focus(); },
  })));
  popover.dataset.kind = "mode";
});
window.addEventListener("focus", () => post({ type: "focusChanged", focused: true }));
window.addEventListener("blur", () => post({ type: "focusChanged", focused: false }));
document.addEventListener("keydown", (ev) => {
  // Esc anywhere in the chat (outside the composer, which handles it) stops a running turn.
  if (ev.key === "Escape" && ev.target === document.body && state.running && !state.permissions.length) post({ type: "cancel" });
});

// ---- Host messages -------------------------------------------------------

window.addEventListener("message", (ev: MessageEvent<HostMessage>) => {
  const m = ev.data;
  switch (m.type) {
    case "connection":
      state.connection = m.state;
      renderChrome();
      return;
    case "session":
      state.hasSession = true;
      state.modes = m.modes;
      state.modeId = m.modeId;
      state.model = m.model;
      vscode.setState({ sessionId: m.sessionId });
      renderChrome();
      return;
    case "reset":
      state.hasSession = false;
      resetTranscript();
      return;
    case "update": {
      const u = m.update;
      if (u.sessionUpdate === "available_commands_update") state.commands = u.availableCommands;
      else if (u.sessionUpdate === "current_mode_update") state.modeId = u.currentModeId;
      else if (u.sessionUpdate === "usage_update") state.usage = { used: u.used, size: u.size };
      const item = timeline.apply(u);
      if (item) schedule(item.id);
      else renderChrome();
      return;
    }
    case "turn": {
      const wasRunning = state.running;
      state.running = m.running;
      if (m.running && !wasRunning) state.runStarted = Date.now();
      if (!m.running && m.stopReason === "cancelled") schedule(timeline.addNotice("info", "Stopped.").id);
      else if (!m.running && (m.stopReason === "max_tokens" || m.stopReason === "max_turn_requests")) {
        schedule(timeline.addNotice("info", "Hermes stopped early: it reached its output or step limit.").id);
      } else if (!m.running && m.stopReason === "refusal") schedule(timeline.addNotice("error", "Hermes could not process that request.").id);
      // Re-render the last item so a live "Thinking" label settles.
      const last = timeline.items.at(-1);
      if (last) schedule(last.id);
      renderChrome();
      return;
    }
    case "notice":
      schedule(timeline.addNotice(m.level, m.text).id);
      return;
    case "permission":
      state.permissions.push({ requestId: m.requestId, toolCall: m.toolCall, options: m.options });
      renderPermission();
      renderChrome();
      return;
    case "permissionResolved": {
      const resolved = state.permissions.find((p) => p.requestId === m.requestId);
      state.permissions = state.permissions.filter((p) => p.requestId !== m.requestId);
      const diff = resolved?.toolCall.content?.find((c): c is DiffContent => c.type === "diff");
      if (diff) {
        const tool = timeline.attachProposedDiff(diff);
        if (tool) schedule(tool.id);
      }
      renderPermission();
      renderChrome();
      if (!state.permissions.length) input.focus();
      return;
    }
    case "activeEditor":
      if (m.mention?.path !== state.editorMention?.path) state.includeEditor = true;
      state.editorMention = m.mention;
      renderChrome();
      return;
    case "files":
      state.files = m.files;
      updateMenu();
      return;
    case "mention":
      if (!state.attachments.some((a) => a.path === m.mention.path && JSON.stringify(a.range) === JSON.stringify(m.mention.range))) {
        state.attachments.push(m.mention);
      }
      renderChips();
      return;
    case "model":
      state.model = m.model;
      renderChrome();
      return;
    case "focus":
      input.focus();
      return;
    default: {
      const _exhaustive: never = m;
      return _exhaustive;
    }
  }
});

renderChips();
renderChrome();
post({ type: "ready" });
input.focus();
