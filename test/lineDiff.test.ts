import assert from "node:assert/strict";
import { test } from "node:test";
import { diffStats, lineDiff } from "../src/webview/lineDiff.ts";

test("a one-line change produces one hunk with context and real line numbers", () => {
  const before = ["1", "2", "3", "4", "5", "6", "7", "8"].join("\n") + "\n";
  const after = before.replace("5\n", "five\n");
  const hunks = lineDiff(before, after)!;
  assert.equal(hunks.length, 1);
  assert.deepEqual(hunks[0]!.map((l) => `${l.op}${l.text}`), [" 3", " 4", "-5", "+five", " 6", " 7"]);
  assert.equal(hunks[0]!.find((l) => l.op === "+")!.newNo, 5);
  assert.deepEqual(diffStats(hunks), { added: 1, removed: 1 });
});

test("distant changes split into separate hunks", () => {
  const lines = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`);
  const after = [...lines];
  after[1] = "changed 2";
  after[27] = "changed 28";
  const hunks = lineDiff(lines.join("\n"), after.join("\n"))!;
  assert.equal(hunks.length, 2);
});

test("identical text has no hunks and CRLF does not count as a change", () => {
  assert.deepEqual(lineDiff("a\nb\n", "a\r\nb\r\n"), []);
});

test("pure insertions keep surrounding lines as context", () => {
  const hunks = lineDiff("a\nc\n", "a\nb\nc\n")!;
  assert.deepEqual(hunks[0]!.map((l) => `${l.op}${l.text}`), [" a", "+b", " c"]);
});
