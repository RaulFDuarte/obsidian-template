/**
 * The day strip's state machine, in plain TS (no DOM, no React), so Android and
 * Wear OS can reuse it with their own drawing.
 *
 * Levels (Enter saves at any level, Esc goes up one or cancels at level 0):
 * - 0 · dia: an endless row of days. ←/→ one day, Shift+←/→ one week, Home back to the
 *   first allowed day. ↓ goes down to level 1.
 * - 1 · ordem: the chosen day's list (scheduled missions and routine blocks) with a slot
 *   for the item being scheduled. ↑/↓ move the slot (order only). ↓ past the last position,
 *   or →, goes down to level 2; ↑ above the first goes back to level 0.
 * - 2 · hora: the absolute Dial (see dial.ts), which takes every key but Esc (back to
 *   level 1, dropping the time turned there) and Enter.
 *
 * API
 * - `initDayStrip(value)`: `value` = `{ date, time? }` of the item being scheduled.
 * - `reduceDayStrip(state, input, context)` → `{ state, handled, done? }`.
 *   `done` = `{ type: 'commit', result }` | `{ type: 'cancel' }`.
 *   Inputs: `{ type: 'key', key, shift?, repeat? }`, `{ type: 'pick-day', date }`,
 *   `{ type: 'scroll-days', days }`, `{ type: 'pick-slot', index }`, `{ type: 'open-dial' }`,
 *   `{ type: 'dial', input: DialInput }` (mouse on the dial).
 *   Context: `{ today, min?, items, time?, now? }`, where `items` is the list of the day in
 *   `state.date` (without the item being scheduled) and `time` its current time, if any.
 * - `DayStripResult`: `{ date, time?, position? }`. `position` only when saved from level 1 or 2:
 *   `{ index, afterId?, beforeId? }` in that day's list.
 * - `stripWindow(date, count, min?)`: the days the strip draws when it opens, the chosen one centered.
 * - `followWindow(start, date, count, min?)`: where the window goes after the choice moved (minimal scroll).
 * - `defaultSlot(items, time?)`, `suggestTime(items, slot, ...)`, `dayStripLegend(state)`.
 */

import { addDays, daysBetween, fromMinutes, toMinutes, type Hhmm, type IsoDate } from './datas.ts';
import { dialLegend, dialTime, initDial, reduceDial, type DialInput, type DialLegend, type DialState } from './dial.ts';

export type DayLevel = 0 | 1 | 2;

/** One entry of a day's list (level 1) and a dot under the day (level 0). */
export interface DayItem {
  id: string;
  label: string;
  kind: 'routine' | 'mission' | 'task';
  time?: Hhmm;
  /** Routine blocks have an end; it draws the block's arc on the dial. */
  end?: Hhmm;
}

export interface DayStripState {
  level: DayLevel;
  date: IsoDate;
  /** Level 1: where the item goes in the day's list, 0..items.length. */
  slot: number;
  /** Level 2 only. */
  dial?: DialState;
}

export interface DayStripContext {
  today: IsoDate;
  /** Earliest day allowed (usually today). Without it the strip also runs into the past. */
  min?: IsoDate;
  items: readonly DayItem[];
  /** The item's current time, kept when saving above level 2. */
  time?: Hhmm;
  /** The clock, for suggesting a time on today. */
  now?: Hhmm;
}

export interface DayStripResult {
  date: IsoDate;
  time?: Hhmm;
  position?: { index: number; afterId?: string; beforeId?: string };
}

export type DayStripInput =
  | { type: 'key'; key: string; shift?: boolean; repeat?: boolean }
  | { type: 'pick-day'; date: IsoDate }
  | { type: 'scroll-days'; days: number }
  | { type: 'pick-slot'; index: number }
  | { type: 'open-dial' }
  | { type: 'dial'; input: DialInput };

export interface DayStripOutcome {
  state: DayStripState;
  handled: boolean;
  done?: { type: 'commit'; result: DayStripResult } | { type: 'cancel' };
}

export function initDayStrip(value: { date: IsoDate }): DayStripState {
  return { level: 0, date: value.date, slot: 0 };
}

const later = (a: IsoDate, b: IsoDate) => (a > b ? a : b);

/** `count` days around `date`, starting no earlier than `min`. */
export function stripWindow(date: IsoDate, count: number, min?: IsoDate): IsoDate[] {
  let start = addDays(date, -Math.floor(count / 2));
  if (min !== undefined) start = later(start, min);
  return Array.from({ length: count }, (_, i) => addDays(start, i));
}

/**
 * First day the strip shows after the choice moved, scrolling as little as possible:
 * the window stays put while the chosen day is inside it with `margin` days to spare,
 * else it moves just enough (so a click never slides another day under the pointer).
 */
export function followWindow(start: IsoDate, date: IsoDate, count: number, min?: IsoDate, margin = 1): IsoDate {
  const room = Math.min(margin, Math.floor((count - 1) / 2));
  const at = daysBetween(start, date);
  let next = start;
  if (at < room) next = addDays(date, -room);
  else if (at > count - 1 - room) next = addDays(date, -(count - 1 - room));
  return min !== undefined ? later(next, min) : next;
}

/** Where the slot starts:before the first item later than `time`, or at the end. */
export function defaultSlot(items: readonly DayItem[], time?: Hhmm): number {
  if (time === undefined) return items.length;
  const at = items.findIndex((item) => item.time !== undefined && item.time > time);
  return at < 0 ? items.length : at;
}

const roundUp = (minutes: number, step: number) => Math.ceil(minutes / step) * step;

/**
 * The time the dial opens on when the item has none: right after the item above the
 * slot (its end, or its time + 30 min), else 09:00; on today, never before now.
 */
export function suggestTime(items: readonly DayItem[], slot: number, date: IsoDate, today: IsoDate, now?: Hhmm): Hhmm {
  let minutes = 9 * 60;
  for (let i = Math.min(slot, items.length) - 1; i >= 0; i--) {
    const item = items[i]!;
    if (item.end !== undefined) {
      minutes = toMinutes(item.end);
      break;
    }
    if (item.time !== undefined) {
      minutes = toMinutes(item.time) + 30;
      break;
    }
  }
  if (date === today && now !== undefined) minutes = Math.max(minutes, roundUp(toMinutes(now), 5));
  return fromMinutes(Math.min(minutes, 23 * 60 + 55));
}

function commit(state: DayStripState, ctx: DayStripContext): DayStripOutcome {
  const result: DayStripResult = { date: state.date };
  const time = state.level === 2 && state.dial ? dialTime(state.dial) : ctx.time;
  if (time !== undefined) result.time = time;
  if (state.level >= 1) {
    const index = Math.min(state.slot, ctx.items.length);
    result.position = { index };
    if (index > 0) result.position.afterId = ctx.items[index - 1]!.id;
    if (index < ctx.items.length) result.position.beforeId = ctx.items[index]!.id;
  }
  return { state, handled: true, done: { type: 'commit', result } };
}

function moveDay(state: DayStripState, days: number, ctx: DayStripContext): DayStripState {
  let date = addDays(state.date, days);
  if (ctx.min !== undefined) date = later(date, ctx.min);
  return { level: 0, date, slot: 0 };
}

function openDial(state: DayStripState, ctx: DayStripContext): DayStripState {
  const time = ctx.time ?? suggestTime(ctx.items, state.slot, state.date, ctx.today, ctx.now);
  return { ...state, level: 2, dial: initDial({ mode: 'absolute', time }) };
}

export function reduceDayStrip(state: DayStripState, input: DayStripInput, ctx: DayStripContext): DayStripOutcome {
  const ok = (next: DayStripState): DayStripOutcome => ({ state: next, handled: true });
  const slots = ctx.items.length;

  switch (input.type) {
    case 'pick-day':
      return ok({ level: 0, date: ctx.min !== undefined ? later(input.date, ctx.min) : input.date, slot: 0 });
    case 'scroll-days':
      return ok(moveDay(state, input.days, ctx));
    case 'pick-slot':
      return ok({ level: 1, date: state.date, slot: Math.max(0, Math.min(slots, input.index)) });
    case 'open-dial':
      return state.level === 2 ? ok(state) : ok(openDial(state.level === 0 ? { ...state, slot: defaultSlot(ctx.items, ctx.time) } : state, ctx));
    case 'dial': {
      if (state.level !== 2 || !state.dial) return { state, handled: false };
      const result = reduceDial(state.dial, input.input);
      return { state: { ...state, dial: result.state }, handled: result.handled };
    }
  }

  const { key, shift = false } = input;
  if (key === 'Enter') return commit(state, ctx);

  if (state.level === 0) {
    if (key === 'ArrowLeft' || key === 'ArrowRight') return ok(moveDay(state, (key === 'ArrowLeft' ? -1 : 1) * (shift ? 7 : 1), ctx));
    if (key === 'Home') return ok(moveDay({ ...state, date: ctx.min ?? ctx.today }, 0, ctx));
    if (key === 'ArrowDown') return ok({ ...state, level: 1, slot: defaultSlot(ctx.items, ctx.time) });
    if (key === 'Escape') return { state, handled: true, done: { type: 'cancel' } };
    return { state, handled: false };
  }

  if (state.level === 1) {
    if (key === 'ArrowUp') return ok(state.slot === 0 ? { ...state, level: 0 } : { ...state, slot: state.slot - 1 });
    if (key === 'ArrowDown') return ok(state.slot >= slots ? openDial(state, ctx) : { ...state, slot: state.slot + 1 });
    if (key === 'ArrowRight') return ok(openDial(state, ctx));
    if (key === 'Escape') return ok({ ...state, level: 0 });
    return { state, handled: false };
  }

  // Level 2: the dial owns the keys; Esc drops the time turned here and goes back up.
  if (key === 'Escape') {
    const { dial: _dial, ...rest } = state;
    return ok({ ...rest, level: 1 });
  }
  if (!state.dial) return { state, handled: false };
  const result = reduceDial(state.dial, input);
  return { state: { ...state, dial: result.state }, handled: result.handled };
}

/** Keys for the page legend at the strip's current level. */
export function dayStripLegend(state: DayStripState): DialLegend {
  if (state.level === 2 && state.dial) return dialLegend(state.dial, 'voltar');
  if (state.level === 1) {
    return [
      [['↑', '↓'], 'ordem'],
      [['→'], 'hora'],
      [['Enter'], 'gravar'],
      [['Esc'], 'voltar'],
    ];
  }
  return [
    [['←', '→'], 'dia'],
    [['Shift', '←', '→'], 'semana'],
    [['↓'], 'ordem e hora'],
    [['Enter'], 'gravar'],
    [['Esc'], 'cancelar'],
  ];
}
