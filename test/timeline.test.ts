import assert from "node:assert/strict";
import { test } from "node:test";
import { Timeline } from "../src/webview/timeline.ts";

const text = (t: string) => ({ type: "text" as const, text: t });

test("streams chunks with one messageId into one message and starts a new one per id", () => {
  const t = new Timeline();
  t.apply({ sessionUpdate: "agent_message_chunk", messageId: "m1", content: text("Hel") });
  t.apply({ sessionUpdate: "agent_message_chunk", messageId: "m1", content: text("lo") });
  t.apply({ sessionUpdate: "agent_message_chunk", messageId: "m2", content: text("Again") });
  assert.deepEqual(t.items.map((i) => i.kind === "assistant" && i.text), ["Hello", "Again"]);
});

test("keeps thoughts separate from the reply that follows them", () => {
  const t = new Timeline();
  t.apply({ sessionUpdate: "agent_thought_chunk", messageId: "m1", content: text("plan") });
  t.apply({ sessionUpdate: "agent_message_chunk", messageId: "m1", content: text("answer") });
  assert.deepEqual(t.items.map((i) => i.kind), ["thought", "assistant"]);
});

test("tool updates merge into their call; updates for unknown calls are ignored", () => {
  const t = new Timeline();
  t.apply({ sessionUpdate: "tool_call", toolCallId: "tc1", title: "read_file: a.txt", kind: "read", locations: [{ path: "a.txt" }] });
  t.apply({ sessionUpdate: "tool_call_update", toolCallId: "tc1", status: "completed", content: [{ type: "content", content: text("1|hi") }] });
  t.apply({ sessionUpdate: "tool_call_update", toolCallId: "edit-approval-1", status: "completed" });
  assert.equal(t.items.length, 1);
  const tool = t.tool("tc1")!;
  assert.equal(tool.status, "completed");
  assert.equal(tool.toolKind, "read");
  assert.equal(tool.title, "read_file: a.txt");
  assert.deepEqual(tool.locations, [{ path: "a.txt" }]);
});

test("a prompt queued while busy is not duplicated when Hermes echoes it", () => {
  const t = new Timeline();
  t.addUser("first", [], false);
  t.addUser("follow up", [], true);
  t.apply({ sessionUpdate: "agent_message_chunk", messageId: "m1", content: text("done with first") });
  t.apply({ sessionUpdate: "user_message_chunk", content: text("follow up") });
  const users = t.items.filter((i) => i.kind === "user");
  assert.equal(users.length, 2);
  const last = t.items.at(-1)!;
  assert.ok(last.kind === "user" && last.text === "follow up" && !last.queued);
});

test("replayed user messages each become their own item", () => {
  const t = new Timeline();
  t.apply({ sessionUpdate: "user_message_chunk", content: text("one") });
  t.apply({ sessionUpdate: "user_message_chunk", content: text("two") });
  assert.equal(t.items.length, 2);
});

test("an edit approval's diff attaches to the open edit call on that file", () => {
  const t = new Timeline();
  t.apply({ sessionUpdate: "tool_call", toolCallId: "done", title: "patch: notes.txt", kind: "edit", status: "completed", locations: [{ path: "notes.txt" }] });
  t.apply({ sessionUpdate: "tool_call", toolCallId: "open", title: "patch: notes.txt", kind: "edit", locations: [{ path: "notes.txt" }] });
  const diff = { type: "diff" as const, path: "C:\\work\\notes.txt", oldText: "a\n", newText: "b\n" };
  assert.equal(t.attachProposedDiff(diff)?.id, "open");
  assert.equal(t.tool("done")!.proposedDiff, undefined);
});

test("consecutive plan updates replace the latest plan instead of stacking", () => {
  const t = new Timeline();
  t.apply({ sessionUpdate: "plan", entries: [{ content: "a", priority: "high", status: "pending" }] });
  t.apply({ sessionUpdate: "plan", entries: [{ content: "a", priority: "high", status: "completed" }] });
  assert.equal(t.items.length, 1);
  const plan = t.items[0]!;
  assert.ok(plan.kind === "plan" && plan.entries[0]!.status === "completed");
});
