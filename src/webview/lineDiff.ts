// Line diff for inline previews: LCS over lines, grouped into hunks with context. Pure.

export type DiffLine = { op: " " | "+" | "-"; text: string; oldNo?: number; newNo?: number };
export type Hunk = DiffLine[];

/** Above this many cells the preview gives up and points the user at the diff editor. */
const MAX_CELLS = 400_000;

export function splitLines(text: string): string[] {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  if (lines.at(-1) === "") lines.pop();
  return lines;
}

export function lineDiff(oldText: string, newText: string, context = 2): Hunk[] | null {
  const a = splitLines(oldText);
  const b = splitLines(newText);
  // Trim the common prefix/suffix first: edits are usually small islands in large files.
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const n = endA - start;
  const m = endB - start;
  if (n * m > MAX_CELLS) return null;

  // lcs[i][j] = LCS length of a[start+i..endA) and b[start+j..endB)
  const lcs = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i]![j] = a[start + i] === b[start + j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
    }
  }

  const lines: DiffLine[] = [];
  for (let k = 0; k < start; k++) lines.push({ op: " ", text: a[k]!, oldNo: k + 1, newNo: k + 1 });
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[start + i] === b[start + j]) {
      lines.push({ op: " ", text: a[start + i]!, oldNo: start + i + 1, newNo: start + j + 1 });
      i++;
      j++;
    } else if (i < n && (j === m || lcs[i + 1]![j]! >= lcs[i]![j + 1]!)) {
      // Removals before additions on ties, the order every diff viewer uses.
      lines.push({ op: "-", text: a[start + i]!, oldNo: start + i + 1 });
      i++;
    } else {
      lines.push({ op: "+", text: b[start + j]!, newNo: start + j + 1 });
      j++;
    }
  }
  for (let k = 0; k < a.length - endA; k++) {
    lines.push({ op: " ", text: a[endA + k]!, oldNo: endA + k + 1, newNo: endB + k + 1 });
  }

  // Keep changed lines plus `context` lines around them; split into hunks at gaps.
  const keep = lines.map(() => false);
  lines.forEach((l, idx) => {
    if (l.op === " ") return;
    for (let d = Math.max(0, idx - context); d <= Math.min(lines.length - 1, idx + context); d++) keep[d] = true;
  });
  const hunks: Hunk[] = [];
  let current: Hunk | null = null;
  lines.forEach((l, idx) => {
    if (!keep[idx]) {
      current = null;
      return;
    }
    if (!current) hunks.push((current = []));
    current.push(l);
  });
  return hunks;
}

export function diffStats(hunks: Hunk[]): { added: number; removed: number } {
  let added = 0;
  let removed = 0;
  for (const h of hunks) for (const l of h) l.op === "+" ? added++ : l.op === "-" ? removed++ : 0;
  return { added, removed };
}
