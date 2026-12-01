/**
 * Saving a note that someone else may be editing too (Obsidian, the phone
 * through git, the service), in plain TS. Nothing typed is ever lost:
 *
 * - The editor saves with the version it read. A 409 brings the vault's text.
 * - `merge3(base, mine, theirs)` merges line by line against what was read. A
 *   clean merge (the two sides changed different lines) is saved over the
 *   new version and shown in the editor.
 * - When both changed the same lines, the vault's text wins in the editor and
 *   mine goes to a copy next to the note (`conflictCopyPath`), named in the
 *   notice, as Obsidian's sync does.
 */

/** For each line of `a`, the index of the same line in `b` in a longest common subsequence, or -1. */
function matchLines(a: readonly string[], b: readonly string[]): Int32Array {
  const match = new Int32Array(a.length).fill(-1);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) {
    match[start] = start;
    start++;
  }
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
    match[endA] = endB;
  }
  const n = endA - start;
  const m = endB - start;
  if (n === 0 || m === 0) return match;
  // Classic LCS table over the middle (notes are small; the prefix and suffix are usually most of them).
  const width = m + 1;
  const table = new Uint32Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      table[i * width + j] =
        a[start + i] === b[start + j] ? table[(i + 1) * width + j + 1]! + 1 : Math.max(table[(i + 1) * width + j]!, table[i * width + j + 1]!);
    }
  }
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[start + i] === b[start + j]) {
      match[start + i] = start + j;
      i++;
      j++;
    } else if (table[(i + 1) * width + j]! >= table[i * width + j + 1]!) i++;
    else j++;
  }
  return match;
}

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((line, index) => line === b[index]);

/** Three-way merge by lines. `clean: false` when both sides changed the same place differently (then `text` is mine). */
export function merge3(base: string, mine: string, theirs: string): { clean: boolean; text: string } {
  if (mine === theirs || theirs === base) return { clean: true, text: mine };
  if (mine === base) return { clean: true, text: theirs };
  const B = base.split('\n');
  const M = mine.split('\n');
  const T = theirs.split('\n');
  const toMine = matchLines(B, M);
  const toTheirs = matchLines(B, T);
  const out: string[] = [];
  let b = 0;
  let m = 0;
  let t = 0;
  const chunk = (bEnd: number, mEnd: number, tEnd: number) => {
    const fromBase = B.slice(b, bEnd);
    const fromMine = M.slice(m, mEnd);
    const fromTheirs = T.slice(t, tEnd);
    if (same(fromMine, fromBase)) out.push(...fromTheirs);
    else if (same(fromTheirs, fromBase) || same(fromMine, fromTheirs)) out.push(...fromMine);
    else return false;
    return true;
  };
  for (let k = 0; k < B.length; k++) {
    const inMine = toMine[k]!;
    const inTheirs = toTheirs[k]!;
    if (inMine < m || inTheirs < t) continue;
    if (inMine < 0 || inTheirs < 0) continue;
    if (!chunk(k, inMine, inTheirs)) return { clean: false, text: mine };
    out.push(B[k]!);
    b = k + 1;
    m = inMine + 1;
    t = inTheirs + 1;
  }
  if (!chunk(B.length, M.length, T.length)) return { clean: false, text: mine };
  return { clean: true, text: out.join('\n') };
}

/** Where my side of an unmergeable conflict goes: "Pasta/Nota (conflito 2026-12-01 14h30).md". */
export function conflictCopyPath(path: string, now: Date): string {
  const dot = path.toLowerCase().endsWith('.md') ? path.length - 3 : path.length;
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}h${pad(now.getMinutes())}`;
  return `${path.slice(0, dot)} (conflito ${stamp}).md`;
}

/** The smallest single replacement turning `from` into `to` (keeps the editor's cursor and undo history sane). */
export function minimalChange(from: string, to: string): { from: number; to: number; insert: string } | undefined {
  if (from === to) return undefined;
  let start = 0;
  while (start < from.length && start < to.length && from[start] === to[start]) start++;
  let endFrom = from.length;
  let endTo = to.length;
  while (endFrom > start && endTo > start && from[endFrom - 1] === to[endTo - 1]) {
    endFrom--;
    endTo--;
  }
  return { from: start, to: endFrom, insert: to.slice(start, endTo) };
}

/** What to do after a save came back as a conflict. */
export type ConflictPlan =
  /** Merged cleanly: show `text` and save it over `version`. */
  | { kind: 'merged'; text: string; version: string }
  /** The note is gone: create it again with my text. */
  | { kind: 'recreate'; text: string }
  /** Both changed the same lines: show theirs (at `version`), and save mine as a copy. */
  | { kind: 'copy'; theirs: string; version: string; mine: string };

export function planConflict(base: string, mine: string, theirs: { text: string | null; version: string | null }): ConflictPlan {
  if (theirs.text === null || theirs.version === null) return { kind: 'recreate', text: mine };
  const merged = merge3(base, mine, theirs.text);
  if (merged.clean) return { kind: 'merged', text: merged.text, version: theirs.version };
  return { kind: 'copy', theirs: theirs.text, version: theirs.version, mine };
}
