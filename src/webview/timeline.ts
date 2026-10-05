// Folds ACP session updates into the transcript the chat renders. Pure: no DOM.
import type { PlanEntry, SessionUpdate, ToolCallContent, ToolCallFields, ToolCallLocation, ToolKind, ToolStatus } from "../acpTypes";

export type DiffContent = Extract<ToolCallContent, { type: "diff" }>;

export interface ToolItem {
  kind: "tool";
  id: string;
  title: string;
  status: ToolStatus;
  toolKind?: ToolKind;
  content?: ToolCallContent[];
  locations?: ToolCallLocation[];
  rawInput?: unknown;
  /** Shell command of a terminal call, kept after its result replaces the "$ command" content. */
  command?: string;
  /** The diff Hermes asked approval for, carried over from its permission request (approved or not). */
  proposedDiff?: DiffContent;
}

export type Item =
  | { kind: "user"; id: string; text: string; attachments: string[]; queued: boolean }
  | { kind: "assistant"; id: string; messageId: string | null; text: string }
  | { kind: "thought"; id: string; messageId: string | null; text: string }
  | ToolItem
  | { kind: "plan"; id: string; entries: PlanEntry[] }
  | { kind: "notice"; id: string; level: "error" | "info"; text: string };

export class Timeline {
  readonly items: Item[] = [];
  private seq = 0;

  private add<T extends Item>(item: T): T {
    this.items.push(item);
    return item;
  }

  private newId(prefix: string): string {
    return `${prefix}-${++this.seq}`;
  }

  clear(): void {
    this.items.length = 0;
  }

  addUser(text: string, attachments: string[], queued: boolean): Item {
    return this.add({ kind: "user", id: this.newId("user"), text, attachments, queued });
  }

  addNotice(level: "error" | "info", text: string): Item {
    return this.add({ kind: "notice", id: this.newId("notice"), level, text });
  }

  tool(id: string): ToolItem | undefined {
    return this.items.find((i): i is ToolItem => i.kind === "tool" && i.id === id);
  }

  /** Applies one update and returns the item it created or changed, if any. */
  apply(update: SessionUpdate): Item | undefined {
    switch (update.sessionUpdate) {
      case "user_message_chunk": {
        if (update.content.type !== "text") return undefined;
        const text = update.content.text;
        // A prompt sent while Hermes was busy is shown immediately as queued; Hermes echoes it when it runs.
        const queued = this.items.find((i) => i.kind === "user" && i.queued && i.text.trim() === text.trim());
        if (queued && queued.kind === "user") {
          queued.queued = false;
          this.items.splice(this.items.indexOf(queued), 1);
          this.items.push(queued);
          return queued;
        }
        return this.addUser(text, [], false);
      }
      case "agent_message_chunk":
      case "agent_thought_chunk": {
        if (update.content.type !== "text") return undefined;
        const kind = update.sessionUpdate === "agent_message_chunk" ? "assistant" : "thought";
        const messageId = update.messageId ?? null;
        const last = this.items.at(-1);
        const target = messageId
          ? this.items.find((i) => i.kind === kind && i.messageId === messageId)
          : last?.kind === kind && last.messageId === null ? last : undefined;
        if (target && (target.kind === "assistant" || target.kind === "thought")) {
          target.text += update.content.text;
          return target;
        }
        return this.add({ kind, id: this.newId(kind), messageId, text: update.content.text });
      }
      case "tool_call": {
        const existing = this.tool(update.toolCallId);
        const fields = toolFields(update);
        if (existing) return Object.assign(existing, fields);
        return this.add({ status: "pending", ...fields, kind: "tool", id: update.toolCallId, title: update.title ?? "Tool" });
      }
      case "tool_call_update": {
        // Updates for calls we never saw (Hermes' synthetic approval bubbles) have nothing to attach to.
        const existing = this.tool(update.toolCallId);
        return existing ? Object.assign(existing, toolFields(update)) : undefined;
      }
      case "plan": {
        const plan = this.items.findLast((i) => i.kind === "plan");
        if (plan && plan.kind === "plan" && this.items.at(-1) === plan) {
          plan.entries = update.entries;
          return plan;
        }
        return this.add({ kind: "plan", id: this.newId("plan"), entries: update.entries });
      }
      case "available_commands_update":
      case "current_mode_update":
      case "session_info_update":
      case "usage_update":
        return undefined;
      default: {
        const _exhaustive: never = update;
        return _exhaustive;
      }
    }
  }

  /** Attaches a decided edit approval's diff to the open edit call on the same file. */
  attachProposedDiff(diff: DiffContent): ToolItem | undefined {
    const base = (p: string) => p.replace(/\\/g, "/").split("/").pop();
    const target = this.items.findLast(
      (i): i is ToolItem => i.kind === "tool" && i.status !== "completed" && i.status !== "failed"
        && (i.locations ?? []).some((l) => base(l.path) === base(diff.path)),
    );
    if (target) target.proposedDiff = diff;
    return target;
  }
}

/** The command of a terminal call: from its raw input, or the "$ command" line Hermes puts in its content. */
export function commandOf(fields: Pick<ToolCallFields, "content" | "rawInput">): string | null {
  const raw = fields.rawInput;
  if (raw && typeof raw === "object" && "command" in raw && typeof raw.command === "string") return raw.command;
  for (const c of fields.content ?? []) {
    if (c.type === "content" && c.content.type === "text") {
      const m = c.content.text.match(/^\$ (.+)$/m);
      if (m) return m[1]!;
    }
  }
  return null;
}

function toolFields(update: ToolCallFields): Partial<ToolItem> {
  const out: Partial<ToolItem> = {};
  const command = update.kind === "execute" ? commandOf(update) : null;
  if (command) out.command = command;
  if (update.kind != null) out.toolKind = update.kind;
  if (update.title != null) out.title = update.title;
  if (update.status != null) out.status = update.status;
  if (update.content != null) out.content = update.content;
  if (update.locations != null && update.locations.length) out.locations = update.locations;
  if (update.rawInput !== undefined) out.rawInput = update.rawInput;
  return out;
}
