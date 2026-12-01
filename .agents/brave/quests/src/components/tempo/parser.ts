/**
 * Deterministic pt-BR parser for the mission creator's single line (no AI).
 * Plain TS, no DOM: the same file runs on Android and Wear OS.
 *
 * API
 *   parseMission(text, { today, areas }) → ParsedMission
 *
 * - `today`: IsoDate the relative words resolve against (never the clock).
 * - `areas`: the AreaOption list for `#texto` (see areas.ts).
 *
 * ParsedMission
 * - `title`: the text without the recognized pieces, spaces collapsed, quote marks removed.
 * - `scheduled?` (⏳), `deadline?` (📅): IsoDate.
 * - `time?`: "HH:mm".
 * - `area?`: the best AreaMatch for the first `#texto`; `areaQuery` is the raw text after "#".
 * - `tokens`: every recognized piece with `[start, end)` positions into `text`, in order,
 *   for highlighting. Kinds: 'date', 'deadline', 'time', 'area', 'quoted'.
 *
 * What it recognizes (case and accents optional: "amanha", "sabado", "ate"):
 * - Dates → ⏳: hoje, amanhã, depois de amanhã; segunda..domingo (also "-feira", "seg", "qua",
 *   "qui", "sex", "sáb"; never "ter" or "dom", which are ordinary words), always the next one
 *   strictly after today; dia 12 (next day 12, skipping months without it); 12/12, 12/12/27,
 *   12/12/2027 (without a year: this year, or next if it passed); em/daqui a N dias|semanas|meses
 *   (N in digits or um..dez); semana que vem / próxima semana (next Monday); mês que vem /
 *   próximo mês (the 1st); fim de semana (the next Saturday, today if it is Saturday). An optional
 *   "na/no/em/nesta/neste/nessa/nesse/próxima" before is part of the piece.
 * - Deadline → 📅: "até <data>" or "prazo <data>" (also "prazo:", "até o dia 12").
 * - Times: 14:30, 9h, 9h30, 14h, às 9, às 9h, às 3 da tarde, meio-dia, meia-noite.
 *   A bare "1h" to "5h" (no "às", no ":") is read as a duration and left as text.
 * - Area: `#texto` (letters required, so "#123" is text), `#area/epico` for an epic.
 * - Text between "..." or “...” is never interpreted. An unclosed quote protects the rest.
 *
 * Only the first piece of each kind counts; later ones stay in the title as plain text.
 *
 *   segments(text, tokens) → the text cut at the tokens, in order, for drawing the highlight.
 */

import {
  addDays, addMonths, firstOfNextMonth, isValidDate, isoDate, nextMonday, nextWeekday,
  splitDate, toEpochDay, weekday, type Hhmm, type IsoDate,
} from './datas.ts';
import { searchAreas, type AreaMatch, type AreaOption } from './areas.ts';

export type TokenKind = 'date' | 'deadline' | 'time' | 'area' | 'quoted';

export interface Token {
  kind: TokenKind;
  start: number;
  end: number;
  /** The piece as typed. */
  text: string;
  /** date/deadline: IsoDate; time: "HH:mm"; area: the query after "#"; quoted: the inner text. */
  value: string;
  /** Only for 'area': the best match, if any. */
  match?: AreaMatch;
}

export interface ParsedMission {
  title: string;
  scheduled?: IsoDate;
  deadline?: IsoDate;
  time?: Hhmm;
  area?: AreaMatch;
  areaQuery?: string;
  tokens: Token[];
}

export interface ParseOptions {
  today: IsoDate;
  areas?: readonly AreaOption[];
}

// Word edges that understand accented letters (\b does not).
const BEFORE = '(?<![\\p{L}\\p{N}_#])';
const AFTER = '(?![\\p{L}\\p{N}]|-\\p{L})';

const NUMBER_WORDS: Record<string, number> = {
  um: 1, uma: 1, dois: 2, duas: 2, 'três': 3, tres: 3, quatro: 4, cinco: 5,
  seis: 6, sete: 7, oito: 8, nove: 9, dez: 10,
};
const NUMBER = `(\\d{1,3}|${Object.keys(NUMBER_WORDS).join('|')})`;

const WEEKDAY_WORDS: [RegExp, number][] = [
  [/^seg/, 1], [/^ter/, 2], [/^qua/, 3], [/^qui/, 4], [/^sex/, 5], [/^s[áa]b/, 6], [/^dom/, 0],
];

interface Rule {
  source: string;
  resolve: (groups: (string | undefined)[], today: IsoDate) => IsoDate | undefined;
}

const fold = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function numberOf(word: string): number {
  return /^\d+$/.test(word) ? Number(word) : NUMBER_WORDS[fold(word)] ?? NaN;
}

const DATE_RULES: Rule[] = [
  { source: 'depois\\s+de\\s+amanh[ãa]', resolve: (_, today) => addDays(today, 2) },
  { source: 'hoje', resolve: (_, today) => today },
  { source: 'amanh[ãa]', resolve: (_, today) => addDays(today, 1) },
  {
    source:
      '(?:pr[óo]xim[ao]\\s+)?(segunda|ter[çc]a|quarta|quinta|sexta)(?:-feira|\\s+feira)?|(?:pr[óo]xim[ao]\\s+)?(s[áa]bado|domingo|seg|qua|qui|sex|s[áa]b)',
    resolve: ([a, b], today) => {
      const word = fold(a ?? b ?? '');
      const wd = WEEKDAY_WORDS.find(([pattern]) => pattern.test(word))?.[1];
      return wd === undefined ? undefined : nextWeekday(today, wd);
    },
  },
  {
    source: '(?:dia\\s+)?(\\d{1,2})/(\\d{1,2})(?:/(\\d{4}|\\d{2}))?',
    resolve: ([d, m, y], today) => {
      const day = Number(d);
      const month = Number(m);
      if (y !== undefined) {
        const year = y.length === 2 ? 2000 + Number(y) : Number(y);
        return isValidDate(year, month, day) ? isoDate(year, month, day) : undefined;
      }
      const [thisYear] = splitDate(today);
      for (const year of [thisYear, thisYear + 1, thisYear + 2, thisYear + 3, thisYear + 4]) {
        if (isValidDate(year, month, day) && isoDate(year, month, day) >= today) return isoDate(year, month, day);
      }
      return undefined;
    },
  },
  {
    source: 'dia\\s+(\\d{1,2})',
    resolve: ([d], today) => {
      const day = Number(d);
      if (day < 1 || day > 31) return undefined;
      let [year, month] = splitDate(today);
      for (let i = 0; i < 12; i++) {
        if (isValidDate(year, month, day) && isoDate(year, month, day) >= today) return isoDate(year, month, day);
        month += 1;
        if (month > 12) [year, month] = [year + 1, 1];
      }
      return undefined;
    },
  },
  {
    source: `(?:em|daqui\\s+a)\\s+${NUMBER}\\s+(dias?|semanas?|m[eê]s|meses)`,
    resolve: ([n, unit], today) => {
      const count = numberOf(n ?? '');
      if (!Number.isFinite(count) || count < 1) return undefined;
      const u = fold(unit ?? '');
      if (u.startsWith('dia')) return addDays(today, count);
      if (u.startsWith('semana')) return addDays(today, count * 7);
      return addMonths(today, count);
    },
  },
  { source: 'semana\\s+que\\s+vem|pr[óo]xima\\s+semana', resolve: (_, today) => nextMonday(today) },
  { source: 'm[eê]s\\s+que\\s+vem|pr[óo]ximo\\s+m[eê]s', resolve: (_, today) => firstOfNextMonth(today) },
  {
    source: 'fim\\s+de\\s+semana',
    resolve: (_, today) => (weekday(today) === 6 ? today : nextWeekday(today, 6)),
  },
];

const DATE_PREFIX = '(?:(?:na|no|em|nesta|neste|nessa|nesse)\\s+)?';
const DEADLINE_PREFIX = '(?:at[ée]|prazo:?)\\s+(?:(?:o|a|na|no)\\s+)?';

interface TimeRule {
  source: string;
  resolve: (groups: (string | undefined)[]) => Hhmm | undefined;
}

const hhmm = (h: number, m: number): Hhmm | undefined =>
  Number.isInteger(h) && Number.isInteger(m) && h >= 0 && h <= 23 && m >= 0 && m <= 59
    ? `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
    : undefined;

/** "3 da tarde" → 15; "12 da noite" → 0; "7 da manhã" → 7. */
function withPeriod(hour: number, period: string | undefined): number {
  if (!period) return hour;
  const p = fold(period);
  if (p.startsWith('manha') || p.startsWith('madrugada')) return hour === 12 ? 0 : hour;
  if (p === 'noite' && hour === 12) return 0;
  return hour < 12 ? hour + 12 : hour;
}

const PERIOD = '(?:\\s+(?:da|de)\\s+(manh[ãa]|tarde|noite|madrugada))?';

const TIME_RULES: TimeRule[] = [
  { source: 'meio[-\\s]dia', resolve: () => '12:00' },
  { source: 'meia[-\\s]noite', resolve: () => '00:00' },
  {
    source: `(?:([àa]s)\\s+)?(\\d{1,2}):(\\d{2})(?:\\s*h)?${PERIOD}`,
    resolve: ([, h, m, period]) => hhmm(withPeriod(Number(h), period), Number(m)),
  },
  {
    source: `(?:([àa]s)\\s+)?(\\d{1,2})h(\\d{2})?${PERIOD}`,
    resolve: ([at, h, m, period]) => {
      const hour = Number(h);
      // "2h" alone is a duration ("estudar 2h"); "às 2h" or "2h da tarde" is a time.
      if (!at && !period && hour < 6) return undefined;
      return hhmm(withPeriod(hour, period), m === undefined ? 0 : Number(m));
    },
  },
  {
    source: `([àa]s)\\s+(\\d{1,2})(?:\\s+horas?)?${PERIOD}`,
    resolve: ([, h, period]) => hhmm(withPeriod(Number(h), period), 0),
  },
];

interface Candidate {
  kind: Exclude<TokenKind, 'quoted'>;
  start: number;
  end: number;
  value: string;
}

function* matches(source: string, text: string): Generator<RegExpExecArray> {
  const regex = new RegExp(`${BEFORE}(?:${source})${AFTER}`, 'giu');
  for (let match = regex.exec(text); match; match = regex.exec(text)) {
    yield match;
    if (match[0].length === 0) regex.lastIndex += 1;
  }
}

interface Quoted {
  start: number;
  end: number;
  closed: boolean;
}

/** Ranges of "..." / “...”, an unclosed one running to the end. */
function quotedRanges(text: string): Quoted[] {
  const ranges: Quoted[] = [];
  let open: { at: number; close: string } | undefined;
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!;
    if (open) {
      if (char === open.close) {
        ranges.push({ start: open.at, end: i + 1, closed: true });
        open = undefined;
      }
    } else if (char === '"') open = { at: i, close: '"' };
    else if (char === '“') open = { at: i, close: '”' };
  }
  if (open) ranges.push({ start: open.at, end: text.length, closed: false });
  return ranges;
}

export function parseMission(text: string, { today, areas = [] }: ParseOptions): ParsedMission {
  const quoted = quotedRanges(text);
  // Quoted text is blanked (same length, so positions hold) before any rule runs.
  let masked = text;
  for (const { start, end } of quoted) masked = masked.slice(0, start) + ' '.repeat(end - start) + masked.slice(end);

  const candidates: Candidate[] = [];
  for (const rule of DATE_RULES) {
    for (const [prefix, kind] of [[DATE_PREFIX, 'date'], [DEADLINE_PREFIX, 'deadline']] as const) {
      for (const match of matches(prefix + `(?:${rule.source})`, masked)) {
        const value = rule.resolve(match.slice(1), today);
        if (value !== undefined && toEpochDay(value) >= toEpochDay(today)) {
          candidates.push({ kind, start: match.index, end: match.index + match[0].length, value });
        }
      }
    }
  }
  for (const rule of TIME_RULES) {
    for (const match of matches(rule.source, masked)) {
      const value = rule.resolve(match.slice(1));
      if (value !== undefined) candidates.push({ kind: 'time', start: match.index, end: match.index + match[0].length, value });
    }
  }
  for (const match of masked.matchAll(/(?<![\p{L}\p{N}_])#([\p{L}\p{N}_\-/›>.]*\p{L}[\p{L}\p{N}_\-/›>.]*)/gu)) {
    const query = match[1]!.replace(/[.\-_/›>]+$/, '');
    candidates.push({ kind: 'area', start: match.index, end: match.index + 1 + query.length, value: query });
  }

  // Leftmost wins; on the same start, the longest ("dia 12/12" over "dia 12").
  candidates.sort((a, b) => a.start - b.start || b.end - a.end);
  const chosen: Candidate[] = [];
  const seen = new Set<string>();
  let reach = 0;
  for (const candidate of candidates) {
    if (candidate.start < reach) continue;
    // A date that only follows an earlier date of the same kind stays text.
    if (seen.has(candidate.kind)) continue;
    chosen.push(candidate);
    seen.add(candidate.kind);
    reach = candidate.end;
  }

  const result: ParsedMission = { title: '', tokens: [] };
  for (const candidate of chosen) {
    const token: Token = { ...candidate, text: text.slice(candidate.start, candidate.end) };
    if (candidate.kind === 'date') result.scheduled = candidate.value;
    else if (candidate.kind === 'deadline') result.deadline = candidate.value;
    else if (candidate.kind === 'time') result.time = candidate.value;
    else {
      result.areaQuery = candidate.value;
      const [best] = searchAreas(candidate.value, areas, 1);
      if (best) {
        token.match = best;
        result.area = best;
      }
    }
    result.tokens.push(token);
  }
  for (const { start, end, closed } of quoted) {
    const value = text.slice(start + 1, closed ? end - 1 : end);
    result.tokens.push({ kind: 'quoted', start, end, text: text.slice(start, end), value });
  }
  result.tokens.sort((a, b) => a.start - b.start);

  // Title: everything but the recognized pieces; quoted text keeps its words, not its marks.
  let title = '';
  let at = 0;
  for (const token of result.tokens) {
    title += text.slice(at, token.start) + (token.kind === 'quoted' ? token.value : ' ');
    at = token.end;
  }
  title += text.slice(at);
  result.title = title
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/^[\s,;:\-]+|[\s,;:\-]+$/g, '')
    .trim();
  return result;
}

/** The text cut at the tokens, in order, for drawing the highlight: plain pieces have no token. */
export function segments(text: string, tokens: readonly Token[]): { text: string; token?: Token }[] {
  const pieces: { text: string; token?: Token }[] = [];
  let at = 0;
  for (const token of tokens) {
    if (token.start > at) pieces.push({ text: text.slice(at, token.start) });
    pieces.push({ text: text.slice(token.start, token.end), token });
    at = token.end;
  }
  if (at < text.length) pieces.push({ text: text.slice(at) });
  return pieces;
}
