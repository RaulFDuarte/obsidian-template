/**
 * Hoje's calendar, in plain TS (no DOM, no React): the three views (dia,
 * semana, mês), the dates each one shows, the items of a day in the user's
 * order, and the ghost of a mission being taken into the calendar.
 *
 * - Week: one column per day, the items in order with the time as a label.
 * - Month: rows of weeks (the ISO week number on the side), each as tall as
 *   its busiest day needs: no "+N".
 * - A day's order: the tasks follow the manual order of the day
 *   (`ordem`, the same file as the Painel's calendar), the rest by time; the
 *   routine blocks fall in by time. An untimed task takes the time of the task
 *   before it, so it stays where the user put it among the blocks.
 *
 * Dates are IsoDate ("YYYY-MM-DD") and the week starts on `firstDay`
 * (0 = domingo), from the vault's `weekStart` or the browser's locale.
 */

import { addDays, daysBetween, isoDate, splitDate, weekday, type Hhmm, type IsoDate } from './components/tempo/datas.ts';

export type CalendarView = 'dia' | 'semana' | 'mes';
export const VIEWS: readonly CalendarView[] = ['dia', 'semana', 'mes'];
export const VIEW_NAMES: Record<CalendarView, string> = { dia: 'dia', semana: 'semana', mes: 'mês' };

/** Ctrl+←/→ on the HOJE title: the next view, wrapping around. */
export const cycleView = (view: CalendarView, step: 1 | -1): CalendarView => VIEWS[(VIEWS.indexOf(view) + step + VIEWS.length) % VIEWS.length]!;

/** The locale's first day of the week (0 = domingo), as the Calendar plugin's "locale" option does. */
export function localeFirstDay(locale: string): number {
  try {
    const info = new Intl.Locale(locale) as Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } };
    const firstDay = (info.getWeekInfo?.() ?? info.weekInfo)?.firstDay;
    if (firstDay !== undefined) return firstDay % 7;
  } catch {
    // an unknown locale: Sunday, like most calendars
  }
  return 0;
}

export const startOfWeek = (date: IsoDate, firstDay: number): IsoDate => addDays(date, -((weekday(date) - firstDay + 7) % 7));

export const weekDates = (date: IsoDate, firstDay: number): IsoDate[] => {
  const start = startOfWeek(date, firstDay);
  return Array.from({ length: 7 }, (_, index) => addDays(start, index));
};

export const startOfMonth = (date: IsoDate): IsoDate => {
  const [year, month] = splitDate(date);
  return isoDate(year, month, 1);
};

/** The weeks (rows of 7 days) that cover the month of `date`: 4 to 6. */
export function monthWeeks(date: IsoDate, firstDay: number): IsoDate[][] {
  const first = startOfMonth(date);
  const [year, month] = splitDate(first);
  const weeks: IsoDate[][] = [];
  for (let start = startOfWeek(first, firstDay); ; start = addDays(start, 7)) {
    const [y, m] = splitDate(start);
    if (y * 12 + m > year * 12 + month) break;
    weeks.push(Array.from({ length: 7 }, (_, index) => addDays(start, index)));
  }
  return weeks;
}

/** ISO 8601 week number (weeks start on Monday; week 1 has the year's first Thursday). */
export function isoWeek(date: IsoDate): number {
  const thursday = addDays(date, 3 - ((weekday(date) + 6) % 7));
  return 1 + Math.floor(daysBetween(isoDate(splitDate(thursday)[0], 1, 1), thursday) / 7);
}

/** A row's week number: the ISO week of its Monday (a Sunday-first row is mostly that week). */
export const rowWeek = (row: readonly IsoDate[]): number => isoWeek(row.find((date) => weekday(date) === 1) ?? row[0]!);

export const isWeekend = (date: IsoDate) => weekday(date) === 0 || weekday(date) === 6;

export const sameMonth = (a: IsoDate, b: IsoDate) => a.slice(0, 7) === b.slice(0, 7);

/** The month on the other side of a Shift+←/→: the same day, clamped to the month's end. */
export function shiftMonth(date: IsoDate, months: number): IsoDate {
  const [year, month, day] = splitDate(date);
  const index = year * 12 + (month - 1) + months;
  const y = Math.floor(index / 12);
  const m = (index % 12) + 1;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return isoDate(y, m, Math.min(day, last));
}

/** Ctrl+←/→ on the items: the selected day one scale over (a day, a week or a month, by the view). */
export function shiftPeriod(date: IsoDate, view: CalendarView, step: 1 | -1): IsoDate {
  if (view === 'dia') return addDays(date, step);
  if (view === 'semana') return addDays(date, 7 * step);
  return shiftMonth(date, step);
}

/**
 * What Q types in the creator when a day other than today is selected: "21/12 " (the year
 * only when it isn't this one, so the parser can't read it as the next occurrence).
 */
export function creatorDateText(date: IsoDate, today: IsoDate): string {
  if (date <= today) return '';
  const [year, month, day] = splitDate(date);
  const base = `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}`;
  return `${year === splitDate(today)[0] ? base : `${base}/${year}`} `;
}

// --- items ---------------------------------------------------------------------

/** A mission of Projetos as the calendar needs it (fontes/projetos.mjs, flattened). */
export interface CalendarMission {
  id: string;
  title: string;
  time?: Hhmm;
  /** ⏳ */
  scheduled?: IsoDate;
  /** 📅 */
  due?: IsoDate;
  done: boolean;
  open: boolean;
  /** The Brave group's note name, when the mission is a group. */
  group?: string;
  area?: string;
}

/** One line of a day: a routine block (every day) or a mission on that day. */
export interface CalendarItem {
  key: string;
  kind: 'block' | 'task' | 'ghost';
  /** The block's id, or the mission's (projetos) id. */
  id: string;
  title: string;
  time?: Hhmm;
  /** ⏳ on this day. */
  scheduled: boolean;
  /** 📅 on this day. */
  due: boolean;
  done: boolean;
  group?: string;
}

export interface RoutineSlot {
  id: string;
  title: string;
  time: Hhmm;
}

/** Missions on a day: ⏳ or 📅 on it (one item when both are). Done ones only by ⏳. */
export function missionsOn(date: IsoDate, missions: readonly CalendarMission[]): CalendarItem[] {
  const items: CalendarItem[] = [];
  for (const mission of missions) {
    const scheduled = mission.scheduled === date;
    const due = mission.due === date && mission.open;
    if (!scheduled && !due) continue;
    if (!mission.open && !mission.done) continue;
    items.push({
      key: `t:${mission.id}`,
      kind: 'task',
      id: mission.id,
      title: mission.title,
      scheduled,
      due,
      done: mission.done,
      ...(mission.time ? { time: mission.time } : {}),
      ...(mission.group ? { group: mission.group } : {}),
    });
  }
  return items;
}

/** Tasks in the day's order: the manual order first, then by time (untimed last), then as given. */
export function orderTasks(tasks: readonly CalendarItem[], order: readonly string[]): CalendarItem[] {
  const rank = new Map(order.map((id, index) => [id, index]));
  return tasks
    .map((task, index) => ({ task, index }))
    .sort(
      (a, b) =>
        (rank.get(a.task.id) ?? Infinity) - (rank.get(b.task.id) ?? Infinity) ||
        (a.task.time ?? '99:99').localeCompare(b.task.time ?? '99:99') ||
        a.index - b.index
    )
    .map(({ task }) => task);
}

/**
 * A day's list with its tasks in the manual order: the tasks keep the slots they already
 * hold (the routine blocks stay put) and fill them in the order of `order`; the ones it
 * doesn't name follow, as they were. `taskId` is undefined for a row that isn't a task.
 */
export function orderTaskSlots<T>(rows: readonly T[], taskId: (row: T) => string | undefined, order: readonly string[]): T[] {
  if (order.length === 0) return [...rows];
  const rank = new Map(order.map((id, index) => [id, index]));
  const slots = rows.flatMap((row, at) => (taskId(row) === undefined ? [] : [at]));
  const tasks = slots
    .map((at, index) => ({ row: rows[at]!, index, rank: rank.get(taskId(rows[at]!)!) ?? Infinity }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index);
  const out = [...rows];
  slots.forEach((at, index) => (out[at] = tasks[index]!.row));
  return out;
}

/** Shift+↑/↓: `id` swapped with its neighbour in the day's task ids; undefined at the edge. */
export function reorderTask(ids: readonly string[], id: string, step: -1 | 1): string[] | undefined {
  const at = ids.indexOf(id);
  const to = at + step;
  if (at < 0 || to < 0 || to >= ids.length) return undefined;
  const next = [...ids];
  [next[at], next[to]] = [next[to]!, next[at]!];
  return next;
}

/** Routine blocks fall in among the ordered tasks by time (an untimed task takes the time of the one before it). */
export function mergeBlocks(tasks: readonly CalendarItem[], blocks: readonly RoutineSlot[]): CalendarItem[] {
  const pending = [...blocks].sort((a, b) => a.time.localeCompare(b.time));
  const out: CalendarItem[] = [];
  let effective = '';
  for (const task of tasks) {
    effective = task.time ?? effective;
    while (pending[0] && effective !== '' && pending[0].time <= effective) out.push(blockItem(pending.shift()!));
    out.push(task);
  }
  return [...out, ...pending.map(blockItem)];
}

const blockItem = (block: RoutineSlot): CalendarItem => ({
  key: `b:${block.id}`,
  kind: 'block',
  id: block.id,
  title: block.title,
  time: block.time,
  scheduled: false,
  due: false,
  done: false,
});

export interface DayInput {
  missions: readonly CalendarMission[];
  blocks: readonly RoutineSlot[];
  /** `{ "YYYY-MM-DD": [id, ...] }` */
  order: Readonly<Record<string, readonly string[]>>;
}

/** A day's whole list: blocks and missions in order. */
export function dayItems(date: IsoDate, input: DayInput, withBlocks = true): CalendarItem[] {
  const tasks = orderTasks(missionsOn(date, input.missions), input.order[date] ?? []);
  return withBlocks ? mergeBlocks(tasks, input.blocks) : tasks;
}

// --- the ghost (Shift+→ on a Tarefas card) -----------------------------------------

/** A mission being taken into the calendar: nothing is written before Enter. */
export interface Ghost {
  /** The projetos id of the mission (resolved from the card). */
  id: string;
  title: string;
  date: IsoDate;
  /** Its place among the day's tasks (0 = first). */
  slot: number;
  /** ⏳ (agendar, the default) or 📅 (prazo). */
  kind: 'scheduled' | 'due';
}

/** The day's tasks without the ghost's mission (it may already be on that day). */
const tasksWithout = (date: IsoDate, input: DayInput, id: string) =>
  orderTasks(missionsOn(date, input.missions), input.order[date] ?? []).filter((task) => task.id !== id);

/** Where a ghost lands on a day it enters: at the end of the day's tasks. */
export const ghostSlotOn = (date: IsoDate, input: DayInput, id: string) => tasksWithout(date, input, id).length;

/** The day's list with the ghost in its slot. */
export function dayWithGhost(date: IsoDate, input: DayInput, ghost: Ghost, withBlocks = true): CalendarItem[] {
  const tasks = tasksWithout(date, input, ghost.id);
  if (ghost.date === date) {
    const slot = Math.max(0, Math.min(ghost.slot, tasks.length));
    tasks.splice(slot, 0, {
      key: `g:${ghost.id}`,
      kind: 'ghost',
      id: ghost.id,
      title: ghost.title,
      scheduled: ghost.kind === 'scheduled',
      due: ghost.kind === 'due',
      done: false,
    });
  }
  return withBlocks ? mergeBlocks(tasks, input.blocks) : tasks;
}

/** The ghost's keys: ←/→ a day, ↑/↓ its place in the day, Tab ⏳/📅. Returns the moved ghost. */
export function moveGhost(ghost: Ghost, input: DayInput, move: 'left' | 'right' | 'up' | 'down' | 'week-up' | 'week-down' | 'switch', min: IsoDate): Ghost {
  if (move === 'switch') return { ...ghost, kind: ghost.kind === 'scheduled' ? 'due' : 'scheduled' };
  if (move === 'up' || move === 'down') {
    const max = tasksWithout(ghost.date, input, ghost.id).length;
    return { ...ghost, slot: Math.max(0, Math.min(max, ghost.slot + (move === 'up' ? -1 : 1))) };
  }
  const days = { left: -1, right: 1, 'week-up': -7, 'week-down': 7 }[move];
  const date = addDays(ghost.date, days);
  if (date < min) return ghost;
  return { ...ghost, date, slot: ghostSlotOn(date, input, ghost.id) };
}

/** What Enter writes: the date field and the day's new manual order (projetos ids). */
export function ghostWrite(ghost: Ghost, input: DayInput): { field: 'data' | 'prazo'; date: IsoDate; order: string[] } {
  const tasks = tasksWithout(ghost.date, input, ghost.id).map((task) => task.id);
  tasks.splice(Math.max(0, Math.min(ghost.slot, tasks.length)), 0, ghost.id);
  return { field: ghost.kind === 'scheduled' ? 'data' : 'prazo', date: ghost.date, order: tasks };
}

// --- the week as an hour grid (config "semana em grade") ------------------------------

/** First and last hours the grid draws, widened to fit every timed item. */
export function gridHours(times: readonly Hhmm[], from = 7, to = 22): [number, number] {
  let first = from;
  let last = to;
  for (const time of times) {
    const hour = Number(time.slice(0, 2));
    first = Math.min(first, hour);
    last = Math.max(last, hour + 1);
  }
  return [first, Math.min(24, last)];
}

// --- the mosaic -----------------------------------------------------------------

/**
 * The smallest horizontal scroll that brings [left, right] inside [viewLeft,
 * viewRight] with a margin: 0 when it is already in view. A section wider than
 * the view lines up with the view's left edge.
 */
export function minimalScroll(viewLeft: number, viewRight: number, left: number, right: number, margin = 0): number {
  if (left < viewLeft + margin) return left - viewLeft - margin;
  if (right > viewRight - margin) return Math.min(right - viewRight + margin, left - viewLeft - margin);
  return 0;
}
