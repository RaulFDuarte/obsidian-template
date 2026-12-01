/**
 * The palette's search (`/`): screens, missions, projects (areas and epics)
 * and notes in one list, best first. Plain TS. Notes come from the service's
 * search (by name and content); the rest is ranked here.
 */

export type PaletteKind = 'tela' | 'missao' | 'projeto' | 'nota';

export interface PaletteItem {
  kind: PaletteKind;
  /** Unique within its kind (a screen id, a mission id, an area id, a note path). */
  id: string;
  label: string;
  /** Muted text after the label (the area, the folder, a content snippet). */
  hint?: string;
  /** For missions shown in Projetos: the area to open. */
  area?: string;
}

/** Lowercase, no accents, no emoji or punctuation, single spaces. */
export function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/**
 * How well `query` matches `text` (0 = not at all). Every word of the query must
 * match: whole text > text starts with it > a word starts with it > contains it >
 * letters in order, close together (only for single words of 2+ letters). Shorter texts win ties.
 */
export function score(query: string, text: string): number {
  const q = normalize(query);
  const t = normalize(text);
  if (!q) return 1;
  if (!t) return 0;
  if (t === q) return 1000;
  let total = 0;
  for (const word of q.split(' ')) {
    let best = 0;
    if (t.startsWith(word)) best = 600;
    else if (t.split(' ').some((part) => part.startsWith(word))) best = 400;
    else if (t.includes(word)) best = 250;
    else if (word.length >= 2 && !q.includes(' ')) {
      let at = -1;
      let gaps = 0;
      for (const char of word) {
        const next = t.indexOf(char, at + 1);
        if (next < 0) return 0;
        if (at >= 0) gaps += next - at - 1;
        at = next;
      }
      // Letters scattered across a long title are noise, not a match.
      if (gaps > word.length * 2) return 0;
      best = Math.max(1, 120 - gaps * 4);
    }
    if (best === 0) return 0;
    total += best;
  }
  return total - Math.min(t.length, 200) / 10;
}

/** Order of kinds on a tie, and what the empty query shows first. */
const KIND_RANK: Record<PaletteKind, number> = { tela: 0, projeto: 1, missao: 2, nota: 3 };

/**
 * The list for a query: local items ranked by `score`, then the service's notes
 * (already ranked by it) after the items that beat them. At most `limit`.
 */
export function rankPalette(query: string, items: readonly PaletteItem[], notes: readonly PaletteItem[], limit = 30): PaletteItem[] {
  if (!normalize(query)) return items.filter((item) => item.kind === 'tela' || item.kind === 'projeto').slice(0, limit);
  const ranked = items
    .map((item, index) => ({ item, index, value: score(query, item.label) }))
    .filter((entry) => entry.value > 0)
    .sort((a, b) => b.value - a.value || KIND_RANK[a.item.kind] - KIND_RANK[b.item.kind] || a.index - b.index);
  // A note found by name scores like the rest; one found only by content goes after them.
  const strong = ranked.filter((entry) => entry.value >= 200).map((entry) => entry.item);
  const weak = ranked.filter((entry) => entry.value < 200).map((entry) => entry.item);
  const named = notes.filter((note) => score(query, note.label) >= 200);
  const byContent = notes.filter((note) => !named.includes(note));
  return [...strong, ...named, ...weak, ...byContent].slice(0, limit);
}
