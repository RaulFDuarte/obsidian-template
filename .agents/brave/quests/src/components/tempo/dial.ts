/**
 * The analog dial's state and math, in plain TS (no DOM, no React): the same
 * reducer drives the desktop (keys, mouse wheel, drag) and, later, Wear OS
 * (rotary crown = wheel, finger on the bezel = drag).
 *
 * Two faces of one component:
 * - 'relative' (adiar): a 60 min ring with only the minute hand. Every lap is +1 h.
 *   The center reads "+45 min → 13:15". Enter without turning = +30 min.
 * - 'absolute' (hora): a 12 h clock with both hands (the hour selected at first, → goes to the minute). Tab swaps manhã/tarde, ←/→ select the
 *   hour or the minute, ↑/↓ raise/lower the selected one (hour: 1 h; minute: 5 min, held
 *   5 → 15 → 30, Shift = 1 min) and digits set it (hour: 9 or 14 or 09; two digits, or a
 *   first digit of 3+, finish it and move on to the minute; minute: 05 or 45, a first digit
 *   of 6+ finishes it). Clicking a number on the face sets the selected hand to it;
 *   clicking the hour or minute in the readout selects it. The wheel on the left half
 *   turns the hour, on the right half the minute.
 * - 'relative': ←/→ accelerate while held (5 → 15 → 30 min per step; Shift = 1 min).
 * In both: drag in a circle, wheel = 5 min (fine = 1 min), and the day's blocks as arcs on the rim.
 *
 * API
 * - `initDial({ mode: 'absolute', time })` or `initDial({ mode: 'relative', from, maxOffset? })`.
 * - `reduceDial(state, input)` → `{ state, handled, done? }`, `done` = 'commit' | 'cancel'.
 *   Inputs: `{ type: 'key', key, shift?, repeat? }` (KeyboardEvent.key names),
 *   `{ type: 'wheel', steps, side?, fine? }` (steps > 0 turns forward),
 *   `{ type: 'select', hand }` (click on the readout), `{ type: 'pick', number }` (click on a
 *   face number, 1..12: the selected hand goes to it, hour or number × 5 minutes),
 *   `{ type: 'drag-start', angle, radius? }`, `{ type: 'drag-move', angle, fine? }`, `{ type: 'drag-end' }`
 *   (angle in degrees, 0 at 12 o'clock, clockwise; radius 0..1 from the center).
 * - Reading: `dialTime(state)` ("HH:mm" shown/committed), `committedOffset(state)` (relative),
 *   `minuteAngle`, `hourAngle`, `laps`, `sweep`, `isAfternoon`, `blockArcs(state, blocks)`, `dialLegend`.
 * - Helpers: `accelStep(repeats)`, `stepTo(value, step, dir)`, `angleOf(dx, dy)`, `angleDelta(from, to)`.
 */

import { formatDuration, fromMinutes, toMinutes, type Hhmm } from './datas.ts';

export type DialMode = 'relative' | 'absolute';
export type DialHand = 'hour' | 'minute';

export interface DialState {
  mode: DialMode;
  /** absolute: minutes since midnight (0..1439). relative: the base time, in minutes. */
  value: number;
  /** relative only: minutes added to the base. */
  offset: number;
  maxOffset: number;
  /** absolute only: which hand the keyboard turns. */
  focus: DialHand;
  /** absolute only: digits typed so far for the selected hand ("1" waiting for "4"). */
  typed: string;
  /** Turned at least once (relative: Enter without turning means +30 min). */
  touched: boolean;
  /** How many auto-repeated arrow presses in a row, for the acceleration. */
  repeats: number;
  drag?: { hand: DialHand; angle: number; raw: number; start: number };
}

export type DialInput =
  | { type: 'key'; key: string; shift?: boolean; repeat?: boolean }
  | { type: 'wheel'; steps: number; side?: 'left' | 'right'; fine?: boolean }
  | { type: 'select'; hand: DialHand }
  | { type: 'pick'; number: number }
  | { type: 'drag-start'; angle: number; radius?: number }
  | { type: 'drag-move'; angle: number; fine?: boolean }
  | { type: 'drag-end' };

export interface DialResult {
  state: DialState;
  handled: boolean;
  done?: 'commit' | 'cancel';
}

/** A routine block or a scheduled item, drawn as an arc on the rim. */
export interface DialBlock {
  start: Hhmm;
  /** Without an end, the arc is a short mark (DEFAULT_MARK minutes). */
  end?: Hhmm;
  label?: string;
  tone?: 'routine' | 'mission' | 'task';
}

export interface DialArc {
  /** Degrees, 0 at 12 o'clock, clockwise; end > start. */
  startAngle: number;
  endAngle: number;
  label?: string;
  tone: NonNullable<DialBlock['tone']>;
  /** The dial's time falls inside this block: a collision. */
  hit: boolean;
}

export type DialLegend = [string[], string][];

export const DEFAULT_POSTPONE = 30;
const DEFAULT_MARK = 10;
const DAY = 1440;

export function initDial(
  options: { mode: 'absolute'; time: Hhmm } | { mode: 'relative'; from: Hhmm; maxOffset?: number },
): DialState {
  if (options.mode === 'absolute') {
    return { mode: 'absolute', value: toMinutes(options.time), offset: 0, maxOffset: 0, focus: 'hour', typed: '', touched: false, repeats: 0 };
  }
  const base = toMinutes(options.from);
  return {
    mode: 'relative',
    value: base,
    offset: 0,
    maxOffset: Math.max(0, options.maxOffset ?? DAY - 1 - base),
    focus: 'minute',
    typed: '',
    touched: false,
    repeats: 0,
  };
}

/** Minutes per arrow press while the key is held: 5, then 15, then 30. */
export function accelStep(repeats: number): number {
  if (repeats < 10) return 5;
  if (repeats < 25) return 15;
  return 30;
}

/** One step in `dir`, landing on a multiple of `step` (13:07 +5 → 13:10, -5 → 13:05). */
export function stepTo(value: number, step: number, dir: 1 | -1): number {
  return dir > 0 ? Math.floor(value / step) * step + step : Math.ceil(value / step) * step - step;
}

const wrapDay = (minutes: number) => ((minutes % DAY) + DAY) % DAY;
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** Pointer offset from the center (screen coordinates, y down) → degrees from 12 o'clock, clockwise. */
export function angleOf(dx: number, dy: number): number {
  const degrees = (Math.atan2(dx, -dy) * 180) / Math.PI;
  return (degrees + 360) % 360;
}

/** Shortest signed turn from one angle to another, in (-180, 180]. */
export function angleDelta(from: number, to: number): number {
  const d = (((to - from) % 360) + 540) % 360 - 180;
  return d === -180 ? 180 : d;
}

/** Moves the hand by `minutes` (relative: the offset; absolute: the time). */
function turn(state: DialState, next: number): DialState {
  if (state.mode === 'relative') return { ...state, offset: clamp(next, 0, state.maxOffset), touched: true };
  return { ...state, value: wrapDay(next), typed: '', touched: true };
}

const current = (state: DialState) => (state.mode === 'relative' ? state.offset : state.value);

export function reduceDial(state: DialState, input: DialInput): DialResult {
  const ok = (next: DialState): DialResult => ({ state: next, handled: true });

  if (input.type === 'key') {
    const repeats = input.repeat ? state.repeats + 1 : 0;
    const base = { ...state, repeats };
    switch (input.key) {
      case 'ArrowRight':
      case 'ArrowLeft': {
        const dir = input.key === 'ArrowRight' ? 1 : -1;
        // Absolute: ← selects the hour and → the minute, nothing turns.
        if (state.mode === 'absolute') return ok({ ...base, focus: dir < 0 ? 'hour' : 'minute', typed: '' });
        const step = input.shift ? 1 : accelStep(repeats);
        return ok(turn(base, stepTo(current(state), step, dir)));
      }
      case 'ArrowUp':
      case 'ArrowDown': {
        if (state.mode === 'relative') return { state, handled: false };
        const dir = input.key === 'ArrowUp' ? 1 : -1;
        const cleared = { ...base, typed: '' };
        if (state.focus === 'hour') return ok(turn(cleared, state.value + dir * 60));
        return ok(turn(cleared, stepTo(state.value, input.shift ? 1 : accelStep(repeats), dir)));
      }
      case 'Tab':
        if (state.mode === 'relative') return { state, handled: false };
        return ok(turn(base, state.value + (state.value < 720 ? 720 : -720)));
      case 'Enter':
        return { state, handled: true, done: 'commit' };
      case 'Escape':
        return { state, handled: true, done: 'cancel' };
      default:
        if (state.mode === 'absolute' && /^\d$/.test(input.key)) return ok(typeDigit(state, Number(input.key)));
        return { state, handled: false };
    }
  }

  if (input.type === 'select') {
    return state.mode === 'absolute' ? ok({ ...state, focus: input.hand, typed: '' }) : { state, handled: false };
  }

  if (input.type === 'pick') {
    if (state.mode !== 'absolute' || !Number.isInteger(input.number) || input.number < 1 || input.number > 12) return { state, handled: false };
    const base = { ...state, typed: '' };
    if (state.focus === 'hour') return ok(turn(base, Math.floor(state.value / 720) * 720 + (input.number % 12) * 60 + (state.value % 60)));
    return ok(turn(base, Math.floor(state.value / 60) * 60 + (input.number % 12) * 5));
  }

  if (input.type === 'wheel') {
    if (input.steps === 0) return { state, handled: true };
    const dir = input.steps > 0 ? 1 : -1;
    let next = state;
    for (let i = 0; i < Math.abs(input.steps); i++) {
      if (next.mode === 'absolute' && input.side === 'left') next = turn({ ...next, focus: 'hour' }, next.value + dir * 60);
      else {
        const moved = turn(next, stepTo(current(next), input.fine ? 1 : 5, dir));
        next = next.mode === 'absolute' ? { ...moved, focus: 'minute' } : moved;
      }
    }
    return ok(next);
  }

  if (input.type === 'drag-start') {
    // Absolute: the outer ring (where the minute hand ends) turns minutes, the inside turns hours.
    const hand: DialHand = state.mode === 'absolute' && (input.radius ?? 1) < 0.62 ? 'hour' : 'minute';
    // The hand jumps to the pointer inside the current hour (minute hand) or half-day
    // (hour hand), then follows it, carrying across 12 like a real clock.
    const now = current(state);
    const raw =
      hand === 'minute'
        ? Math.floor(now / 60) * 60 + input.angle / 6
        : Math.floor(now / 720) * 720 + (Math.round(input.angle / 30) % 12) * 60 + (now % 60);
    const start = now;
    const next = { ...state, focus: state.mode === 'absolute' ? hand : state.focus, drag: { hand, angle: input.angle, raw, start } };
    return ok(applyDrag(next, false));
  }

  if (input.type === 'drag-move') {
    if (!state.drag) return { state, handled: false };
    const delta = angleDelta(state.drag.angle, input.angle);
    const raw = state.drag.raw + (state.drag.hand === 'minute' ? delta / 6 : delta * 2);
    return ok(applyDrag({ ...state, drag: { ...state.drag, angle: input.angle, raw } }, input.fine ?? false));
  }

  // drag-end
  if (!state.drag) return { state, handled: false };
  const { drag: _drag, ...rest } = state;
  return ok(rest);
}

/** A digit for the selected hand of the absolute face (see the header for the rules). */
function typeDigit(state: DialState, digit: number): DialState {
  const hour = Math.floor(state.value / 60);
  const minute = state.value % 60;
  const half = state.value >= 720 ? 12 : 0;
  const first = state.typed === '' ? String(digit) : state.typed + String(digit);
  const typed = Number(first) > (state.focus === 'hour' ? 23 : 59) ? String(digit) : first;
  const number = Number(typed);
  if (state.focus === 'hour') {
    // One digit keeps the half of the day; two digits 13..23 are exact, 0..12 keep it too.
    const next = typed.length === 1 || number <= 12 ? (number % 12) + half : number;
    const done = typed.length === 2 || number >= 3;
    const moved = turn(state, next * 60 + minute);
    return done ? { ...moved, focus: 'minute', typed: '' } : { ...moved, typed };
  }
  const moved = turn(state, hour * 60 + number);
  const done = typed.length === 2 || number >= 6;
  return { ...moved, typed: done ? '' : typed };
}

function applyDrag(state: DialState, fine: boolean): DialState {
  const drag = state.drag!;
  if (drag.hand === 'hour') {
    // The hour hand moves in whole hours and keeps the minutes.
    return { ...turn(state, drag.start + Math.round((drag.raw - drag.start) / 60) * 60), drag };
  }
  const step = fine ? 1 : 5;
  const next = turn(state, Math.round(drag.raw / step) * step);
  // Relative: at 0 or at the end the hand stops; the raw angle must not run ahead of it.
  const clampedRaw = state.mode === 'relative' ? clamp(drag.raw, -3, state.maxOffset + 3) : drag.raw;
  return { ...next, drag: { ...drag, raw: clampedRaw } };
}

/** The time shown in the center and committed: absolute value, or base + offset. */
export function dialTime(state: DialState): Hhmm {
  if (state.mode === 'absolute') return fromMinutes(state.value);
  return fromMinutes(state.value + committedOffset(state));
}

/** Relative: the offset Enter commits (+30 min when nothing was turned). */
export function committedOffset(state: DialState): number {
  if (state.mode === 'absolute') return 0;
  return state.offset === 0 ? Math.min(DEFAULT_POSTPONE, state.maxOffset) : state.offset;
}

/** Degrees of the minute hand. */
export function minuteAngle(state: DialState): number {
  return (current(state) % 60) * 6;
}

/** Degrees of the hour hand (absolute), with the minutes' fraction like a real clock. */
export function hourAngle(state: DialState): number {
  return ((state.value % 720) / 720) * 360;
}

/** Relative: whole hours already added (each lap of the ring). */
export function laps(state: DialState): number {
  return state.mode === 'relative' ? Math.floor(state.offset / 60) : 0;
}

/** Relative: degrees of the progress arc in the current lap (a full ring on an exact hour). */
export function sweep(state: DialState): number {
  if (state.mode !== 'relative' || state.offset === 0) return 0;
  const inLap = state.offset % 60;
  return inLap === 0 ? 360 : inLap * 6;
}

export function isAfternoon(state: DialState): boolean {
  return state.mode === 'absolute' && state.value >= 720;
}

/** Window of time the rim shows: the half-day (absolute) or the current lap's hour (relative). */
export function rimWindow(state: DialState): [start: number, end: number] {
  if (state.mode === 'absolute') {
    const start = state.value >= 720 ? 720 : 0;
    return [start, start + 720];
  }
  const start = state.value + laps(state) * 60;
  return [start, start + 60];
}

/** The blocks that fall in the rim's window, as arcs; `hit` when the dial's time is inside one. */
export function blockArcs(state: DialState, blocks: readonly DialBlock[]): DialArc[] {
  const [from, to] = rimWindow(state);
  const degreesPerMinute = 360 / (to - from);
  const time = toMinutes(dialTime(state));
  const arcs: DialArc[] = [];
  for (const block of blocks) {
    const start = toMinutes(block.start);
    let end = block.end === undefined ? start + DEFAULT_MARK : toMinutes(block.end);
    if (end <= start) end = block.end === undefined ? start + DEFAULT_MARK : DAY;
    const s = Math.max(start, from);
    const e = Math.min(end, to);
    if (e <= s) continue;
    arcs.push({
      startAngle: (s - from) * degreesPerMinute,
      endAngle: (e - from) * degreesPerMinute,
      label: block.label,
      tone: block.tone ?? 'routine',
      hit: time >= start && time < end,
    });
  }
  return arcs;
}

/** Center text of the relative face: "+45 min" and "→ 13:15". */
export function relativeLabel(state: DialState): { offset: string; time: string } {
  return { offset: `+${formatDuration(committedOffset(state))}`, time: `→ ${dialTime(state)}` };
}

/** Keys for the page legend. `escape`: what Esc does where the dial is used. */
export function dialLegend(state: DialState, escape = 'cancelar'): DialLegend {
  if (state.mode === 'relative') {
    return [
      [['←', '→'], 'adiar'],
      [['Shift', '←', '→'], '1 min'],
      [['Enter'], state.offset === 0 ? `+${DEFAULT_POSTPONE} min` : 'adiar'],
      [['Esc'], escape],
    ];
  }
  return [
    [['←', '→'], 'hora/minuto'],
    [['↑', '↓'], state.focus === 'hour' ? 'hora' : 'minuto'],
    [['0-9'], 'digitar'],
    [['Tab'], 'manhã/tarde'],
    [['Enter'], 'gravar'],
    [['Esc'], escape],
  ];
}
