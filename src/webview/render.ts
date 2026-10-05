// Turns transcript items into DOM. Markdown comes from marked with raw HTML disabled.
import { Marked, type Tokens } from "marked";
import type { PermissionOption, ToolCallContent, ToolCallFields, ToolKind } from "../acpTypes";
import { h, icon } from "./dom";
import { diffStats, lineDiff } from "./lineDiff";
import { commandOf, type DiffContent, type Item, type ToolItem } from "./timeline";

export interface Actions {
  openFile(path: string, line?: number): void;
  openDiff(diff: DiffContent, title: string): void;
  /** Re-renders a transcript item (after a local toggle). */
  rerender(id: string): void;
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const md = new Marked({ gfm: true, breaks: false });
md.use({
  renderer: {
    // Model output is untrusted: show raw HTML as text instead of interpreting it.
    html: (token: Tokens.HTML | Tokens.Tag) => escapeHtml(token.text),
    code: (token: Tokens.Code) => {
      const lang = (token.lang ?? "").split(/\s/)[0] ?? "";
      return `<div class="codeblock"><div class="codeblock-head"><span>${escapeHtml(lang)}</span>`
        + `<button class="icon-btn copy" title="Copy" aria-label="Copy code"><span class="codicon codicon-copy"></span></button></div>`
        + `<pre><code>${escapeHtml(token.text)}</code></pre></div>`;
    },
    link(token: Tokens.Link) {
      const text = this.parser.parseInline(token.tokens);
      return `<a href="#" data-href="${escapeHtml(token.href)}" title="${escapeHtml(token.href)}">${text}</a>`;
    },
    image: (token: Tokens.Image) => escapeHtml(token.text || token.href),
  },
});

export function markdown(text: string, actions: Actions): HTMLElement {
  const el = h("div", { class: "md" });
  el.innerHTML = md.parse(text, { async: false });
  el.addEventListener("click", (ev) => {
    const target = ev.target as HTMLElement;
    const copy = target.closest("button.copy");
    if (copy) {
      const code = copy.closest(".codeblock")?.querySelector("code")?.textContent ?? "";
      void navigator.clipboard.writeText(code);
      copy.classList.add("done");
      setTimeout(() => copy.classList.remove("done"), 1200);
      return;
    }
    const link = target.closest("a[data-href]");
    if (!link) return;
    ev.preventDefault();
    const href = link.getAttribute("data-href") ?? "";
    if (/^(https?|mailto):/i.test(href)) {
      // VS Code opens anchors with a real external href in the browser.
      const a = h("a", { href });
      a.click();
      return;
    }
    const m = href.replace(/^file:\/\//, "").match(/^(.*?)(?:#L?(\d+).*)?$/);
    if (m?.[1]) actions.openFile(decodeURIComponent(m[1]), m[2] ? Number(m[2]) : undefined);
  });
  return el;
}

// Hermes titles tool calls "<tool_name>: <subject>".
const VERBS: Record<string, string> = {
  read_file: "Read", write_file: "Write", patch: "Edit", search_files: "Search", terminal: "Run", process: "Process",
  web_search: "Web search", web_extract: "Fetch", execute_code: "Run code", delegate_task: "Delegate", todo: "Plan",
  memory: "Memory", session_search: "Search sessions", skill_view: "Skill", skill_manage: "Skill", skills_list: "Skills",
  vision_analyze: "Look", browser_navigate: "Browse",
};
const KIND_ICONS: Record<ToolKind, string> = {
  read: "file", edit: "edit", delete: "trash", move: "arrow-swap", search: "search", execute: "terminal",
  think: "lightbulb", fetch: "globe", switch_mode: "settings", other: "tools",
};

export function toolLabel(title: string): { verb: string; subject: string } {
  const m = title.match(/^([a-z][a-z0-9_]*): ?([\s\S]*)$/);
  if (!m) return { verb: title, subject: "" };
  const name = m[1]!;
  const verb = VERBS[name] ?? (name.startsWith("browser_") ? "Browser" : name.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()));
  return { verb, subject: m[2] ?? "" };
}

function statusIcon(item: ToolItem): HTMLElement {
  switch (item.status) {
    case "pending":
    case "in_progress":
      return icon("loading", "codicon-modifier-spin status running");
    case "completed":
      return icon("check", "status ok");
    case "failed":
      return icon("error", "status failed");
  }
}

function diffView(diff: DiffContent, actions: Actions, title: string): HTMLElement {
  const hunks = diff.oldText == null ? null : lineDiff(diff.oldText, diff.newText);
  const name = diff.path.replace(/\\/g, "/").split("/").pop() ?? diff.path;
  const open = h("button", { class: "link-btn", onclick: () => actions.openDiff(diff, title) }, icon("diff"), "Open diff");
  if (diff.oldText == null) {
    const lines = diff.newText.split("\n").length;
    return h("div", { class: "diff" },
      h("div", { class: "diff-head" }, h("span", { class: "diff-name" }, name), h("span", { class: "added" }, `new · ${lines} lines`), open),
      h("pre", { class: "diff-body" }, ...diff.newText.split("\n").slice(0, 40).map((l) => h("div", { class: "dl add" }, h("span", { class: "dl-op" }, "+"), l))),
    );
  }
  if (!hunks) {
    return h("div", { class: "diff" }, h("div", { class: "diff-head" }, h("span", { class: "diff-name" }, name), h("span", {}, "Large change"), open));
  }
  const { added, removed } = diffStats(hunks);
  const body = h("pre", { class: "diff-body" });
  hunks.forEach((hunk, idx) => {
    if (idx > 0) body.append(h("div", { class: "dl gap" }, "⋯"));
    for (const line of hunk) {
      const cls = line.op === "+" ? "add" : line.op === "-" ? "del" : "ctx";
      body.append(h("div", { class: `dl ${cls}` },
        h("span", { class: "dl-no" }, String(line.newNo ?? line.oldNo ?? "")),
        h("span", { class: "dl-op" }, line.op === " " ? "" : line.op), line.text || " "));
    }
  });
  return h("div", { class: "diff" },
    h("div", { class: "diff-head" }, h("span", { class: "diff-name" }, name),
      h("span", { class: "added" }, `+${added}`), h("span", { class: "removed" }, `−${removed}`), open),
    body);
}

function contentView(content: ToolCallContent, actions: Actions, title: string): HTMLElement | null {
  if (content.type === "diff") return diffView(content, actions, title);
  if (content.type === "content" && content.content.type === "text") return markdown(content.content.text, actions);
  return null;
}

/** Absolute paths in titles are long; keep the tail that identifies the file. */
function shortPath(p: string): string {
  if (!/^([a-zA-Z]:[\\/]|\/)/.test(p)) return p;
  const parts = p.split(/[\\/]/).filter(Boolean);
  return parts.length > 3 ? `…/${parts.slice(-3).join("/")}` : p;
}

const expanded = new Set<string>();

function toolView(item: ToolItem, actions: Actions): HTMLElement {
  const { verb, subject } = toolLabel(item.title);
  const location = item.locations?.[0];
  const diffs = [...(item.content ?? []).filter((c): c is DiffContent => c.type === "diff"), ...(item.proposedDiff ? [item.proposedDiff] : [])];
  const command = item.command ?? null;
  const body = (item.content ?? []).filter((c) => !(command && c.type === "content" && c.content.type === "text" && c.content.text.startsWith("$ ")));
  const hasDetail = body.length > 0 || diffs.length > 0 || !!command;
  // Edits open with their diff showing; everything else starts collapsed.
  const open = expanded.has(item.id) || (diffs.length > 0 && !expanded.has(`-${item.id}`));

  const target = location
    ? h("a", { href: "#", class: "tool-subject path", title: location.path, onclick: (ev) => { ev.preventDefault(); ev.stopPropagation(); actions.openFile(location.path, location.line ?? undefined); } }, shortPath(subject || location.path))
    : command || subject ? h("span", { class: "tool-subject", title: command ?? subject }, command ?? subject) : null;

  const head = h("div", { class: "tool-head", role: hasDetail ? "button" : undefined, tabindex: hasDetail ? 0 : undefined, "aria-expanded": hasDetail ? String(open) : undefined },
    icon(KIND_ICONS[item.toolKind ?? "other"] ?? "tools", "tool-icon"),
    h("span", { class: "tool-verb" }, verb), target,
    h("span", { class: "spacer" }), statusIcon(item),
    hasDetail ? icon(open ? "chevron-down" : "chevron-right", "chev") : null);

  const el = h("div", { class: `item tool status-${item.status}`, "data-id": item.id }, head);
  if (open && hasDetail) {
    const detail = h("div", { class: "tool-body" });
    if (command) detail.append(h("pre", { class: "command" }, h("span", { class: "prompt" }, "$"), command));
    for (const d of diffs) detail.append(diffView(d, actions, item.title));
    for (const c of body) if (c.type !== "diff") { const v = contentView(c, actions, item.title); if (v) detail.append(v); }
    el.append(detail);
  }
  const toggle = () => {
    if (!hasDetail) return;
    if (open) { expanded.delete(item.id); expanded.add(`-${item.id}`); } else { expanded.add(item.id); expanded.delete(`-${item.id}`); }
    actions.rerender(item.id);
  };
  head.addEventListener("click", toggle);
  head.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); toggle(); } });
  return el;
}

export function renderItem(item: Item, actions: Actions, live: boolean): HTMLElement {
  switch (item.kind) {
    case "user":
      return h("div", { class: `item user${item.queued ? " queued" : ""}`, "data-id": item.id },
        item.attachments.length ? h("div", { class: "user-attachments" }, ...item.attachments.map((a) => h("span", { class: "chip static" }, icon("file"), a))) : null,
        h("div", { class: "user-text" }, item.text),
        item.queued ? h("div", { class: "queued-note" }, icon("clock"), "Queued — Hermes will pick this up next") : null);
    case "assistant":
      return h("div", { class: "item assistant", "data-id": item.id }, markdown(item.text, actions));
    case "thought": {
      const details = h("details", { class: "item thought", "data-id": item.id },
        h("summary", {}, icon("lightbulb"), h("span", {}, live ? "Thinking" : "Thought process"), icon("chevron-right", "chev")),
        h("div", { class: "thought-text" }, item.text.trim()));
      return details;
    }
    case "tool":
      return toolView(item, actions);
    case "plan":
      return h("div", { class: "item plan", "data-id": item.id },
        h("div", { class: "plan-head" }, icon("checklist"), "Plan",
          h("span", { class: "plan-count" }, `${item.entries.filter((e) => e.status === "completed").length}/${item.entries.length}`)),
        h("ul", {}, ...item.entries.map((e) => h("li", { class: `plan-${e.status}` },
          icon(e.status === "completed" ? "pass-filled" : e.status === "in_progress" ? "circle-large-filled" : "circle-large"), h("span", {}, e.content)))));
    case "notice":
      return h("div", { class: `item notice ${item.level}`, "data-id": item.id, role: item.level === "error" ? "alert" : undefined },
        icon(item.level === "error" ? "error" : "info"), h("span", {}, item.text));
  }
}

export interface PermissionView {
  requestId: number;
  toolCall: ToolCallFields;
  options: PermissionOption[];
}

export function permissionView(p: PermissionView, actions: Actions & { choose(optionId: string | null): void; review(): void }): HTMLElement {
  const diff = p.toolCall.content?.find((c): c is DiffContent => c.type === "diff");
  const command = p.toolCall.kind === "execute" ? commandOf(p.toolCall) : null;
  const raw = p.toolCall.rawInput as { description?: unknown } | undefined;
  const reason = typeof raw?.description === "string" && raw.description ? raw.description : null;
  const heading = diff
    ? h("span", {}, "Allow Hermes to edit ", h("code", {}, diff.path.replace(/\\/g, "/").split("/").pop() ?? diff.path), "?")
    : command ? h("span", {}, "Allow Hermes to run this command?") : h("span", {}, p.toolCall.title ?? "Hermes needs your approval");

  const buttons = p.options.map((o, i) =>
    h("button", { class: `perm-option ${o.kind.startsWith("allow") ? "allow" : "reject"}${i === 0 ? " primary" : ""}`, "data-option": o.optionId, onclick: () => actions.choose(o.optionId) },
      h("kbd", {}, String(i + 1)), h("span", {}, o.name)));

  return h("div", { class: "permission", tabindex: -1, role: "group", "aria-label": "Approval request" },
    h("div", { class: "perm-head" }, icon(diff ? "edit" : command ? "terminal" : "shield"), heading),
    reason ? h("div", { class: "perm-reason" }, icon("warning"), `Flagged: ${reason}`) : null,
    diff ? diffView(diff, actions, p.toolCall.title ?? "Proposed edit") : null,
    command ? h("pre", { class: "command" }, h("span", { class: "prompt" }, "$"), command) : null,
    h("div", { class: "perm-options" }, ...buttons),
    h("div", { class: "perm-foot" },
      diff ? h("button", { class: "link-btn", onclick: () => actions.review() }, icon("diff"), "Review in editor") : null,
      h("span", { class: "spacer" }),
      h("span", { class: "hint" }, h("kbd", {}, "Esc"), " to deny")));
}
