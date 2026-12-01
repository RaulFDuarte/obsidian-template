/**
 * Approximate search over the areas (## in Projetos) and epics, for `#texto` in
 * the mission creator and for the area chip's search. Plain TS, no DOM.
 *
 * API
 * - `AreaOption`: `{ id, label, area? }`. Without `area` it is an area; with it, an
 *   epic inside the area whose label is `area` ("Graduação UFABC" › "TCC").
 * - `searchAreas(query, options, limit = 5)`: best matches first, as `AreaMatch[]`
 *   (`{ option, score }`). Empty when nothing matches.
 * - `normalize(text)`: lowercase, no accents, no emoji, words split by spaces.
 *
 * Ranking (per option, the best rule that applies):
 * exact name > name starts with the query > a word starts with it > initials
 * start with it ("gu" → Graduação UFABC) > contains it > every letter in order
 * (fewer gaps first). Areas beat epics on a tie, then shorter names, then the
 * list order. A query with "/" or "›" ("ufabc/tcc") matches the area with the
 * first part and an epic inside it with the second.
 */

export interface AreaOption {
  id: string;
  label: string;
  /** Label of the parent area when this option is an epic. */
  area?: string;
}

export interface AreaMatch {
  option: AreaOption;
  score: number;
}

export function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Score of `query` against one name; 0 when it does not match at all. */
export function scoreName(query: string, name: string): number {
  const q = normalize(query).replace(/ /g, '');
  const n = normalize(name);
  if (!q || !n) return 0;
  const words = n.split(' ');
  const joined = words.join('');
  if (joined === q) return 1000;
  if (joined.startsWith(q)) return 900 - Math.min(99, joined.length - q.length);
  if (words.some((word) => word.startsWith(q))) return 800 - Math.min(99, joined.length - q.length);
  const initials = words.map((word) => word[0]).join('');
  if (q.length >= 2 && initials.startsWith(q)) return 700;
  if (joined.includes(q)) return 600 - Math.min(99, joined.indexOf(q));
  // Subsequence: every letter in order; each skipped letter costs a point.
  let at = 0;
  let gaps = 0;
  for (const char of q) {
    const found = joined.indexOf(char, at);
    if (found < 0) return 0;
    if (at > 0) gaps += found - at;
    at = found + 1;
  }
  return Math.max(1, 500 - gaps * 10);
}

export function searchAreas(query: string, options: readonly AreaOption[], limit = 5): AreaMatch[] {
  const parts = query.split(/[/›>]/).map((part) => part.trim()).filter(Boolean);
  const scored: (AreaMatch & { index: number })[] = [];

  if (parts.length >= 2) {
    const [areaQuery, epicQuery] = [parts[0]!, parts.slice(1).join(' ')];
    options.forEach((option, index) => {
      if (option.area === undefined) return;
      const areaScore = scoreName(areaQuery, option.area);
      const epicScore = scoreName(epicQuery, option.label);
      if (areaScore && epicScore) scored.push({ option, score: Math.min(areaScore, epicScore), index });
    });
  } else {
    options.forEach((option, index) => {
      const score = scoreName(query, option.label);
      if (score) scored.push({ option, score, index });
    });
  }

  scored.sort(
    (a, b) =>
      b.score - a.score ||
      Number(a.option.area !== undefined) - Number(b.option.area !== undefined) ||
      a.option.label.length - b.option.label.length ||
      a.index - b.index,
  );
  return scored.slice(0, limit).map(({ option, score }) => ({ option, score }));
}
