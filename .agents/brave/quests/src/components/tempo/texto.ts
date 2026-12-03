/**
 * Writes what a chip chose back into the creator's line, in plain TS (no DOM): the text
 * stays the source of truth and the chips teach the syntax ("amanhã", "21/12", "14:30",
 * "até 21/12", "#saúde"). Portable to Android and Wear OS with the parser.
 *
 * API
 * - `dateText(date, today)`: "hoje", "amanhã", "21/12" (the next 21/12 from today) or
 *   "25/12/2027" (any other year), always something the parser reads back as `date`.
 * - `areaText(option, options)`: "#saúde", "#Graduação-UFABC/TCC" for an epic; undefined when
 *   the parser would not land on that option (an ambiguous name).
 * - `writePiece(text, kind, value, { today, areas })`: the line with the piece of that kind
 *   (`'date'` ⏳, `'deadline'` 📅 as "até …", `'time'`, `'area'`) replaced by `value`, or
 *   inserted when the line has none (date at the start, time after the date or at the start;
 *   deadline and area at the end), or removed when `value` is null (every piece of that
 *   kind, so a later one does not take over). `value` is an IsoDate, "HH:mm" or an
 *   AreaOption. Returns undefined when the parser would not read the result back as asked
 *   (a piece inside quotes), so the caller can fall back to a chip override.
 * - `toggleDateKind(text, { today, areas })`: the same date written as the other kind
 *   ("amanhã" ↔ "até amanhã"); undefined without exactly one date piece in the line.
 */

import { daysBetween, isoDate, splitDate, type Hhmm, type IsoDate } from './datas.ts';
import { searchAreas, type AreaOption } from './areas.ts';
import { parseMission, type ParseOptions, type Token } from './parser.ts';

export type PieceKind = 'date' | 'deadline' | 'time' | 'area';
export type PieceValue = IsoDate | Hhmm | AreaOption | null;

const pad = (n: number) => String(n).padStart(2, '0');

export function dateText(date: IsoDate, today: IsoDate): string {
  const diff = daysBetween(today, date);
  if (diff === 0) return 'hoje';
  if (diff === 1) return 'amanhã';
  const [year, month, day] = splitDate(date);
  const short = `${pad(day)}/${pad(month)}`;
  // Without a year the parser takes the first one, from the current year on, that is not past.
  const [thisYear] = splitDate(today);
  for (let candidate = thisYear; candidate <= thisYear + 4; candidate++) {
    const iso = isoDate(candidate, month, day);
    const [, m, d] = splitDate(iso);
    if (iso >= today && m === month && d === day) return candidate === year ? short : `${short}/${year}`;
  }
  return `${short}/${year}`;
}

const slug = (name: string) => name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '');

export function areaText(option: AreaOption, options: readonly AreaOption[]): string | undefined {
  const name = slug(option.label);
  const area = option.area === undefined ? undefined : slug(option.area);
  if (!name || area === '') return undefined;
  const text = area === undefined ? name : `${area}/${name}`;
  const [best] = searchAreas(text, options, 1);
  return best?.option.id === option.id ? `#${text}` : undefined;
}

function pieceText(kind: PieceKind, value: Exclude<PieceValue, null>, options: ParseOptions): string | undefined {
  if (kind === 'time') return value as Hhmm;
  if (kind === 'area') return areaText(value as AreaOption, options.areas ?? []);
  const text = dateText(value as IsoDate, options.today);
  return kind === 'deadline' ? `até ${text}` : text;
}

const tokenOf = (text: string, kind: PieceKind, options: ParseOptions): Token | undefined =>
  parseMission(text, options).tokens.find((token) => token.kind === kind);

/** What the parser reads for `kind`, to check that a write took. */
function read(text: string, kind: PieceKind, options: ParseOptions): string | undefined {
  const parsed = parseMission(text, options);
  if (kind === 'date') return parsed.scheduled;
  if (kind === 'deadline') return parsed.deadline;
  if (kind === 'time') return parsed.time;
  return parsed.area?.option.id;
}

/** The text without the token, one space where it was and none at the edges. */
function cut(text: string, token: Token): string {
  const before = text.slice(0, token.start);
  const after = text.slice(token.end);
  if (after === '') return before.replace(/\s+$/, '');
  if (before === '' || /\s$/.test(before)) return before + after.replace(/^\s+/, '');
  return before.replace(/\s+$/, '') + (after === '' || after.startsWith(' ') ? after : ` ${after}`);
}

function insert(text: string, kind: PieceKind, piece: string, options: ParseOptions): string {
  const rest = text.replace(/^\s+/, '');
  if (kind === 'date') return `${piece} ${rest}`;
  if (kind === 'time') {
    const date = tokenOf(text, 'date', options);
    if (!date) return `${piece} ${rest}`;
    const after = text.slice(date.end).replace(/^\s+/, '');
    return `${text.slice(0, date.end)} ${piece}${after === '' ? ' ' : ` ${after}`}`;
  }
  const head = text.replace(/\s+$/, '');
  return head === '' ? piece : `${head} ${piece}`;
}

export function writePiece(text: string, kind: PieceKind, value: PieceValue, options: ParseOptions): string | undefined {
  const expected = value === null ? undefined : kind === 'area' ? (value as AreaOption).id : (value as string);
  let next = text;
  if (value === null) {
    // Every piece of the kind goes: otherwise the next one would take its place.
    for (let guard = 0; guard < 8; guard++) {
      const token = tokenOf(next, kind, options);
      if (!token) break;
      next = cut(next, token);
    }
  } else {
    const piece = pieceText(kind, value, options);
    if (piece === undefined) return undefined;
    const token = tokenOf(text, kind, options);
    next = token ? text.slice(0, token.start) + piece + text.slice(token.end) : insert(text, kind, piece, options);
  }
  return read(next, kind, options) === expected ? next : undefined;
}

export function toggleDateKind(text: string, options: ParseOptions): string | undefined {
  const dates = parseMission(text, options).tokens.filter((token) => token.kind === 'date' || token.kind === 'deadline');
  if (dates.length !== 1) return undefined;
  const token = dates[0]!;
  const to: PieceKind = token.kind === 'date' ? 'deadline' : 'date';
  const piece = pieceText(to, token.value, options);
  if (piece === undefined) return undefined;
  const next = text.slice(0, token.start) + piece + text.slice(token.end);
  return read(next, to, options) === token.value ? next : undefined;
}
