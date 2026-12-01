/**
 * Calendar and clock arithmetic for the time components, in plain TS (no DOM,
 * no Intl, no time zones) so it ports as is to Android and Wear OS.
 *
 * API
 * - `IsoDate`: a local calendar day, "YYYY-MM-DD" (the format of ⏳/📅 in the vault).
 * - `Hhmm`: a local time of day, "HH:mm" 24h (the format of Block.start).
 * - `toEpochDay(date)` / `fromEpochDay(n)`: day number since 1970-01-01, for arithmetic.
 * - `addDays(date, n)`, `daysBetween(a, b)`, `weekday(date)` (0 = domingo).
 * - `isValidDate(y, m, d)`, `isoDate(y, m, d)`, `splitDate(date)`.
 * - `nextWeekday(today, wd)`: the next day with that weekday, strictly after today.
 * - `nextMonday(today)`, `firstOfNextMonth(today)`, `addMonths(date, n)`.
 * - `toMinutes(hhmm)` / `fromMinutes(n)`: minutes since midnight and back (wraps a day).
 * - Labels in pt-BR: `WEEKDAYS_SHORT` ("dom".."sáb"), `MONTHS` ("janeiro"..), `MONTHS_SHORT`,
 *   `dayLabel(date, today)` ("hoje", "amanhã", "sex 4"), `formatDuration(min)` ("1 h 15 min").
 *
 * Every function is total over valid input and never reads the clock: "today" is
 * always a parameter, which keeps the tests and the watch port deterministic.
 */

export type IsoDate = string;
export type Hhmm = string;

const DAY_MS = 86_400_000;

export const WEEKDAYS_SHORT = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'] as const;
export const WEEKDAYS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'] as const;
export const MONTHS = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
] as const;
export const MONTHS_SHORT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'] as const;

export function splitDate(date: IsoDate): [year: number, month: number, day: number] {
  const [y, m, d] = date.split('-').map(Number);
  return [y!, m!, d!];
}

const pad = (n: number) => String(n).padStart(2, '0');

export function isoDate(year: number, month: number, day: number): IsoDate {
  return `${String(year).padStart(4, '0')}-${pad(month)}-${pad(day)}`;
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function isValidDate(year: number, month: number, day: number): boolean {
  return (
    Number.isInteger(year) && Number.isInteger(month) && Number.isInteger(day) &&
    month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month)
  );
}

export function toEpochDay(date: IsoDate): number {
  const [y, m, d] = splitDate(date);
  return Math.round(Date.UTC(y, m - 1, d) / DAY_MS);
}

export function fromEpochDay(n: number): IsoDate {
  const date = new Date(n * DAY_MS);
  return isoDate(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

export function addDays(date: IsoDate, n: number): IsoDate {
  return fromEpochDay(toEpochDay(date) + n);
}

/** b - a, in days. */
export function daysBetween(a: IsoDate, b: IsoDate): number {
  return toEpochDay(b) - toEpochDay(a);
}

/** 0 = domingo ... 6 = sábado. 1970-01-01 was a Thursday. */
export function weekday(date: IsoDate): number {
  return (((toEpochDay(date) + 4) % 7) + 7) % 7;
}

export function nextWeekday(today: IsoDate, wd: number): IsoDate {
  const ahead = (((wd - weekday(today)) % 7) + 7) % 7;
  return addDays(today, ahead === 0 ? 7 : ahead);
}

export function nextMonday(today: IsoDate): IsoDate {
  return nextWeekday(today, 1);
}

/** Same day n months later, clamped to the month's last day (31/01 + 1 = 28/02). */
export function addMonths(date: IsoDate, n: number): IsoDate {
  const [y, m, d] = splitDate(date);
  const index = y * 12 + (m - 1) + n;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return isoDate(year, month, Math.min(d, daysInMonth(year, month)));
}

export function firstOfNextMonth(today: IsoDate): IsoDate {
  const [y, m] = splitDate(today);
  return m === 12 ? isoDate(y + 1, 1, 1) : isoDate(y, m + 1, 1);
}

export function toMinutes(time: Hhmm): number {
  const [h, m] = time.split(':').map(Number);
  return h! * 60 + m!;
}

export function fromMinutes(minutes: number): Hhmm {
  const n = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return `${pad(Math.floor(n / 60))}:${pad(n % 60)}`;
}

/** "hoje", "amanhã", or "sex 4". */
export function dayLabel(date: IsoDate, today: IsoDate): string {
  const diff = daysBetween(today, date);
  if (diff === 0) return 'hoje';
  if (diff === 1) return 'amanhã';
  return `${WEEKDAYS_SHORT[weekday(date)]} ${splitDate(date)[2]}`;
}

/** "45 min", "1 h", "2 h 15 min". */
export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}
