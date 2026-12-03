/**
 * Hoje: the day in one column, ordered by time, or the week and the month.
 *
 * Day (D): the routine blocks (Prática/Rotinas.md) and the agenda (tasks of
 * Projetos with ⏳/📅 today, overdue ones too) side by side; an agenda task
 * with no time written in its text sits at "now", where it's due.
 *
 * Week (W or S) and month (M): from the missions of Projetos (fonte
 * `projetos`) and the routine, laid out by calendar.ts. The week is a list
 * per day (or the hour grid, config "semana em grade"); the month a grid of
 * weeks with every item as a chip. ←/→ walk the days (the edge goes on to the
 * next section), ↑/↓ the items (the month: the weeks), Shift+←/→ the
 * previous or next week or month, Enter on a month day opens its week.
 *
 * The selected day is independent of the view: ←/→ and Ctrl+←/→ change it (a day, a
 * week or a month at a time, by the view), the views keep it, R (and a click on HOJE)
 * goes back to today. A new tab always starts on today's day view.
 *
 * Shift+←/→ moves the selected task to the day before or after (⏳ and the day's order),
 * Shift+↑/↓ moves it in the day's order (the routine blocks keep their time). Enter
 * focuses the task in every view.
 *
 * The HOJE heading is selectable: Ctrl+←/→ there switch day, week, month.
 *
 * The ghost: Shift+→ on a Tarefas card (App calls `place`) brings a copy of
 * it here, and this section takes the keyboard (`grab`) until Enter writes
 * ⏳ or 📅 and the day's order, or Esc drops it. Nothing is written before.
 *
 * No capacity anywhere: just what is on each day.
 *
 * A postpones by kind (the day view): a scheduled task or mission opens the
 * DayStrip (day, order in the day, time); a routine block, the relative dial
 * (today only). Enter on a task opens it as a mission (a task without a group
 * becomes one).
 */

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { completeAgendaItem, completeMission, fetchAgenda, scheduleMission, setDayOrder, type AgendaItem, type Projects } from './flowBrave.ts';
import { getActiveVariant } from './blockVariant.ts';
import { isBlockActiveNow } from './rulesEngine.ts';
import type { Block, Quest } from './types.ts';
import { TodayColumn, type TodayRow } from './components/TodayColumn.tsx';
import { CalendarColumn, CalendarHeader, MonthGrid, WeekGrid, WeekList, monthPeriod, weekPeriod } from './components/Calendar.tsx';
import type { CardDetails } from './components/CardDetails.tsx';
import {
  creatorDateText,
  cycleView,
  dayItems,
  dayWithGhost,
  ghostSlotOn,
  ghostWrite,
  monthWeeks,
  moveGhost,
  orderTaskSlots,
  reorderTask,
  shiftPeriod,
  weekDates,
  type CalendarItem,
  type CalendarView,
  type DayInput,
  type Ghost,
} from './calendar.ts';
import { addDays, dayLabel, type IsoDate } from './components/tempo/datas.ts';
import type { HomeCommand, Legend, SectionModel } from './sections.ts';

const hhmm = (date: Date) => `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;

/** Columns the week and the month take in the mosaic (the day keeps the config's width). */
export const CALENDAR_WIDTH = 8;

/** Blocks and agenda in one list, by time; untimed tasks at `now` (overdue ones first). */
export function todayRows(
  blocks: readonly Block[],
  questsById: ReadonlyMap<string, Quest>,
  agenda: readonly AgendaItem[],
  now: Date,
  /** The day's manual order (projetos ids): the tasks take it, the blocks keep their slots. */
  order: readonly string[] = [],
): TodayRow[] {
  const current = hhmm(now);
  const rows: (TodayRow & { key: string })[] = [
    ...blocks.map((block): TodayRow & { key: string } => {
      const variant = getActiveVariant(block);
      const quests = blockQuests(block, questsById);
      return {
        kind: 'block',
        key: block.scheduledStart,
        id: block.id,
        time: block.scheduledStart,
        title: block.label,
        done: quests.filter((quest) => quest.status === 'done').length,
        total: quests.length,
        now: isBlockActiveNow(block.scheduledStart, now),
        variants: block.variants.length,
        // The first variant is the whole block: only a shorter one is worth naming.
        ...(variant.id !== block.variants[0]?.id ? { variant: variant.label } : {}),
        ...(block.originalStart ? { shiftedFrom: block.originalStart } : {}),
      };
    }),
    ...agenda.map((item): TodayRow & { key: string } => ({
      kind: 'task',
      key: item.time ?? `${current}~${item.overdue ? 0 : 1}`,
      id: item.id,
      title: item.title,
      overdue: item.overdue,
      due: item.due,
      ...(item.time ? { time: item.time } : {}),
      ...(item.category ? { category: item.category } : {}),
      ...(item.group ? { group: item.group } : {}),
    })),
  ];
  const byTime = rows.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)).map(({ key: _key, ...row }): TodayRow => row);
  return orderTaskSlots(byTime, (row) => (row.kind === 'task' ? projectId(row.id) : undefined), order);
}

/** Another day in the day view: the same list the week shows, as rows (nothing of today's state: no block progress, no overdue). */
export function dayRows(date: IsoDate, input: DayInput): TodayRow[] {
  return dayItems(date, input).map((item): TodayRow =>
    item.kind === 'block'
      ? { kind: 'block', id: item.id, time: item.time ?? '', title: item.title, done: 0, total: 0, now: false, variants: 0 }
      : {
          kind: 'task',
          id: `t-${item.id}`,
          title: item.title,
          overdue: false,
          due: item.due,
          done: item.done,
          ...(item.time ? { time: item.time } : {}),
        },
  );
}

/** A block's quests of the active variant (waiting ones left out). */
const blockQuests = (block: Block, questsById: ReadonlyMap<string, Quest>) =>
  getActiveVariant(block)
    .questIds.map((id) => questsById.get(id))
    .filter((quest): quest is Quest => quest !== undefined && quest.status !== 'waiting');

/** An agenda or Tarefas task id ("t-<id>") as the projetos id. */
export const projectId = (id: string) => id.replace(/^t-/, '');

const PERIOD_KEYS: Legend[number][] = [[['R'], 'hoje']];
const MOVE_KEYS: Legend[number][] = [
  [['Shift', '←', '→'], 'mover de dia'],
  [['Shift', '↑', '↓'], 'ordem'],
];

const BLOCK_LEGEND: Legend = [
  [['↑', '↓'], 'escolher'],
  [['Enter'], 'iniciar'],
  [['A'], 'adiar'],
  [['V'], 'próxima variante'],
  [['Shift', 'V'], 'escolher variante'],
  [['Ctrl', '←', '→'], 'dia'],
  ...PERIOD_KEYS,
];
const TASK_LEGEND: Legend = [
  [['↑', '↓'], 'escolher'],
  [['Enter'], 'abrir tarefa'],
  [['C'], 'concluir'],
  [['A'], 'adiar'],
  ...MOVE_KEYS,
  [['Ctrl', '←', '→'], 'dia'],
  ...PERIOD_KEYS,
];

const TITLE_LEGEND: Legend = [
  [['Ctrl', '←', '→'], 'dia · semana · mês'],
  [['R'], 'hoje'],
  [['↓'], 'itens'],
];

const WEEK_LEGEND: Legend = [
  [['←', '→'], 'dia'],
  [['↑', '↓'], 'escolher'],
  [['Enter'], 'abrir'],
  [['C'], 'concluir'],
  ...MOVE_KEYS,
  [['Ctrl', '←', '→'], 'semana'],
  ...PERIOD_KEYS,
];

const MONTH_LEGEND: Legend = [
  [['←', '→'], 'dia'],
  [['↑', '↓'], 'semana'],
  [['Tab'], 'item'],
  [['Enter'], 'abrir'],
  [['S'], 'abrir a semana'],
  ...MOVE_KEYS,
  [['Ctrl', '←', '→'], 'mês'],
  ...PERIOD_KEYS,
];

/** What the keyboard is on, whatever the view: a routine block, or a task (by its projetos id). */
interface Entry {
  kind: 'block' | 'task';
  id: string;
  title: string;
  done: boolean;
}

/** The ghost plus the Tarefas card it came from (which leaves the column once it lands). */
type Placing = Ghost & { cardId: string };

interface TodayOptions {
  enabled: boolean;
  today: IsoDate;
  blocks: readonly Block[];
  questsById: ReadonlyMap<string, Quest>;
  /** The routine note is missing: say how to start one. */
  routineMissing: boolean;
  /** The missions of Projetos (week, month and the ghost) and how to refresh or patch them. */
  projects: Projects | undefined | 'loading';
  setProjects: (projects: Projects) => void;
  reloadProjects: () => void;
  /** First day of the week, 0 = domingo. */
  firstDay: number;
  /** The week as an hour grid (A) instead of a list per day (B). */
  weekGrid: boolean;
  /** A Tarefas card as a mission of Projetos (the ghost and drops need its projetos id). */
  resolveCard: (cardId: string) => { id: string; title: string } | undefined;
  /** The ghost landed: the card leaves Tarefas. */
  onPlaced: (cardId: string) => void;
  /** What a selected task shows when it grows (by projetos id). */
  detailsFor: (missionId: string) => CardDetails | undefined;
  onStartBlock: (blockId: string) => void;
  /** V: the next variant at once. */
  onNextVariant: (blockId: string) => void;
  /** Shift+V: "Qual variante?". */
  onVariant: (blockId: string) => void;
  /** A: the relative dial of a routine block (today only). */
  onPostponeBlock: (blockId: string) => void;
  /** A: the DayStrip of a scheduled task or mission. */
  onSchedule: (item: { id: string; title: string; time?: string }) => void;
  /** Enter on an agenda task: its group (the note's id) or, without one, the task (`t-…`), which becomes a group. */
  onOpenMission: (id: string, title: string) => void;
  onNotice: (text: string | undefined) => void;
}

export function useToday(options: TodayOptions) {
  const { enabled, today, blocks, questsById, projects, onNotice } = options;
  const [agenda, setAgenda] = useState<AgendaItem[] | undefined | 'loading'>('loading');
  const [now, setNow] = useState(() => new Date());
  // A new tab always opens on today's day view: neither the view nor the day outlive the tab.
  const [view, setViewState] = useState<CalendarView>('dia');
  /** The selected day (whatever the view) and the item the keyboard is on (-1: the day itself). */
  const [cursor, setCursor] = useState<{ date: IsoDate; index: number }>({ date: today, index: 0 });
  /** A task just moved (day or order): the selection follows it once it shows up in the list. */
  const [follow, setFollow] = useState<string>();
  const [ghost, setGhost] = useState<Placing>();

  const setView = (next: CalendarView) => {
    setViewState(next);
    setCursor((current) => ({ date: current.date, index: 0 }));
  };
  const goToday = () => setCursor({ date: today, index: 0 });

  const reload = useCallback(() => {
    void fetchAgenda().then(setAgenda);
  }, []);
  useEffect(() => {
    if (enabled) reload();
  }, [enabled, reload]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const loaded = projects !== 'loading' && projects !== undefined ? projects : undefined;
  const input: DayInput = {
    missions: loaded?.missions ?? [],
    blocks: blocks.map((block) => ({ id: block.id, title: block.label, time: block.scheduledStart })),
    order: loaded?.order ?? {},
  };
  const itemsFor = (date: IsoDate, withBlocks = true): CalendarItem[] =>
    ghost ? dayWithGhost(date, input, ghost, withBlocks) : dayItems(date, input, withBlocks);

  /** Today's rows (the summary of D mode always reads these), and the day on screen's. */
  const todayList = todayRows(blocks, questsById, Array.isArray(agenda) ? agenda : [], now, loaded?.order[today]);
  const onToday = cursor.date === today;
  const rows = onToday ? todayList : dayRows(cursor.date, input);
  const selected = Math.max(0, Math.min(cursor.index, rows.length - 1));
  const row = rows[selected];

  // --- actions -------------------------------------------------------------------

  const complete = (id: string) => {
    if (!Array.isArray(agenda)) return;
    const item = agenda.find((other) => other.id === id);
    if (item === undefined) return;
    setAgenda(agenda.filter((other) => other.id !== id));
    void completeAgendaItem(id).then((result) => {
      if (!result.ok) onNotice(`Não consegui concluir "${item.title}": ${result.warnings.join(' ')}`);
      options.reloadProjects();
    });
  };

  const openMission = (target: Extract<TodayRow, { kind: 'task' }>) => options.onOpenMission(target.group ?? target.id, target.title);

  const completeById = (id: string, title: string) => {
    if (!loaded) return;
    options.setProjects({ ...loaded, missions: loaded.missions.map((m) => (m.id === id ? { ...m, done: true, open: false } : m)) });
    void completeMission(id).then((result) => {
      if (!result.ok) onNotice(`Não consegui concluir "${title}": ${result.warnings.join(' ')}`);
      options.reloadProjects();
      reload();
    });
  };
  const completeInCalendar = (item: CalendarItem) => {
    if (item.kind === 'task' && !item.done) completeById(item.id, item.title);
  };

  /** Enter on a calendar item: a block today starts it; a task is opened as a mission (its group, or it becomes one). */
  const openInCalendar = (item: CalendarItem, date: IsoDate) => {
    if (item.kind === 'block') {
      if (date !== today) return false;
      options.onStartBlock(item.id);
      return true;
    }
    if (item.kind !== 'task' || item.done) return false;
    // Today's agenda knows the group's note id; elsewhere the service finds the group from the task.
    const inAgenda = Array.isArray(agenda) ? agenda.find((other) => projectId(other.id) === item.id) : undefined;
    options.onOpenMission(inAgenda?.group ?? `t-${item.id}`, item.title);
    return true;
  };

  // --- moving the selected task (Shift+arrows) ---------------------------------------

  /** The day's manual order, saved; the selection follows the task. */
  const writeOrder = (date: IsoDate, ids: string[], id: string) => {
    if (!loaded) return;
    options.setProjects({ ...loaded, order: { ...loaded.order, [date]: ids } });
    setFollow(id);
    void setDayOrder(date, ids).then((result) => {
      if (!result.ok) onNotice(`Não consegui gravar a ordem do dia: ${result.warnings.join(' ')}`);
      options.reloadProjects();
    });
  };

  /** ⏳ on another day, the task last in that day's order. The selection goes with it. */
  const moveToDay = (task: Entry, to: IsoDate) => {
    if (!loaded) return;
    if (to < today) return onNotice('Esse dia já passou.');
    const ids = [...dayItems(to, input, false).filter((item) => item.kind === 'task' && item.id !== task.id).map((item) => item.id), task.id];
    options.setProjects({
      ...loaded,
      missions: loaded.missions.map((m) => (m.id === task.id ? { ...m, scheduled: to } : m)),
      order: { ...loaded.order, [to]: ids },
    });
    if (Array.isArray(agenda) && to !== today) setAgenda(agenda.filter((other) => projectId(other.id) !== task.id));
    setCursor({ date: to, index: 0 });
    setFollow(task.id);
    void (async () => {
      const result = await scheduleMission(task.id, { data: to });
      if (!result.ok) onNotice(`Não consegui mover "${task.title}": ${result.warnings.join(' ')}`);
      else {
        const ordered = await setDayOrder(to, ids);
        if (!ordered.ok) onNotice(`Movi "${task.title}", mas não gravei a ordem do dia: ${ordered.warnings.join(' ')}`);
      }
      options.reloadProjects();
      reload();
    })();
  };

  /** Writes where the ghost is: ⏳ or 📅, then the day's order. The card leaves Tarefas at once. */
  const land = (placing: Placing) => {
    if (!loaded) return;
    const write = ghostWrite(placing, input);
    setGhost(undefined);
    setCursor({ date: write.date, index: 0 });
    options.setProjects({
      ...loaded,
      missions: loaded.missions.map((m) => (m.id === placing.id ? { ...m, ...(write.field === 'data' ? { scheduled: write.date } : { due: write.date }) } : m)),
      order: { ...loaded.order, [write.date]: write.order },
    });
    options.onPlaced(placing.cardId);
    void (async () => {
      const result = await scheduleMission(placing.id, { [write.field]: write.date });
      if (!result.ok) onNotice(`Não consegui agendar "${placing.title}": ${result.warnings.join(' ')}`);
      else {
        const ordered = await setDayOrder(write.date, write.order);
        if (!ordered.ok) onNotice(`Agendei "${placing.title}", mas não gravei a ordem do dia: ${ordered.warnings.join(' ')}`);
      }
      options.reloadProjects();
      reload();
    })();
  };

  /** Shift+→ on a Tarefas card: its ghost starts today, at the end of the day. */
  const place = (cardId: string) => {
    const mission = options.resolveCard(cardId);
    if (!loaded || !mission) return onNotice('Não achei esta tarefa no Projetos para levar ao calendário.');
    onNotice(undefined);
    setGhost({ ...mission, cardId, date: today, slot: ghostSlotOn(today, input, mission.id), kind: 'scheduled' });
  };

  /** A card dropped on a day (the mouse side of the ghost): lands at the end of that day. */
  const drop = (date: IsoDate, cardId: string, due: boolean) => {
    const mission = options.resolveCard(cardId);
    if (!loaded || !mission) return onNotice('Não achei esta tarefa no Projetos para levar ao calendário.');
    if (date < today) return onNotice('Esse dia já passou.');
    land({ ...mission, cardId, date, slot: ghostSlotOn(date, input, mission.id), kind: due ? 'due' : 'scheduled' });
  };

  // --- what the keys do ---------------------------------------------------------------

  const weekShown = weekDates(ghost?.date ?? cursor.date, options.firstDay);
  const monthShown = monthWeeks(ghost?.date ?? cursor.date, options.firstDay);
  const monthRow = Math.max(0, monthShown.findIndex((week) => week.includes(cursor.date)));
  const cursorItems = itemsFor(cursor.date, view !== 'mes');
  const cursorItem = cursor.index >= 0 ? cursorItems[Math.min(cursor.index, cursorItems.length - 1)] : undefined;
  const entries: Entry[] =
    view === 'dia'
      ? rows.map((each): Entry =>
          each.kind === 'block'
            ? { kind: 'block', id: each.id, title: each.title, done: false }
            : { kind: 'task', id: projectId(each.id), title: each.title, done: each.done === true },
        )
      : cursorItems
          .filter((item) => item.kind !== 'ghost')
          .map((item): Entry => ({ kind: item.kind === 'block' ? 'block' : 'task', id: item.id, title: item.title, done: item.done }));
  const at = view === 'dia' ? selected : cursor.index;
  const entry = at >= 0 ? entries[Math.min(at, entries.length - 1)] : undefined;

  // A task that just moved: the selection lands on it as soon as the list has it.
  useEffect(() => {
    if (follow === undefined) return;
    const found = entries.findIndex((each) => each.kind === 'task' && each.id === follow);
    if (found < 0) return;
    setFollow(undefined);
    setCursor((current) => (current.index === found ? current : { ...current, index: found }));
  });

  const ghostCommand = (cmd: HomeCommand): boolean => {
    if (!ghost) return false;
    const moves: Partial<Record<HomeCommand, Parameters<typeof moveGhost>[2]>> = {
      left: 'left',
      right: 'right',
      up: 'up',
      down: 'down',
      'move-up': 'week-up',
      'move-down': 'week-down',
      switch: 'switch',
    };
    const move = moves[cmd];
    if (move) setGhost({ ...ghost, ...moveGhost(ghost, input, move, today) });
    else if (cmd === 'open') land(ghost);
    else if (cmd === 'back') setGhost(undefined);
    return true; // the ghost owns the keyboard: nothing else happens until Enter or Esc
  };

  const weekCommand = (cmd: HomeCommand): boolean => {
    const day = weekShown.indexOf(cursor.date);
    if (cmd === 'left' || cmd === 'right') {
      const next = weekShown[day + (cmd === 'left' ? -1 : 1)];
      if (next === undefined) return false; // the edge: on to the next section
      setCursor({ date: next, index: Math.max(0, Math.min(cursor.index, itemsFor(next).length - 1)) });
      return true;
    }
    if (!cursorItem) return false;
    if (cmd === 'open') return openInCalendar(cursorItem, cursor.date);
    if (cmd === 'complete' || cmd === 'toggle') return completeInCalendar(cursorItem), cursorItem.kind === 'task';
    if ((cmd === 'variant' || cmd === 'pick-variant') && cursorItem.kind === 'block' && cursor.date === today) {
      return (cmd === 'variant' ? options.onNextVariant : options.onVariant)(cursorItem.id), true;
    }
    return false;
  };

  const monthCommand = (cmd: HomeCommand): boolean => {
    const week = monthShown[monthRow]!;
    const day = week.indexOf(cursor.date);
    if (cmd === 'left' || cmd === 'right') {
      const next = week[day + (cmd === 'left' ? -1 : 1)];
      if (next === undefined) return false;
      setCursor({ date: next, index: 0 });
      return true;
    }
    // Tab walks the chips of the day.
    if (cmd === 'switch') {
      setCursor({ date: cursor.date, index: cursorItems.length === 0 ? 0 : (cursor.index + 1) % cursorItems.length });
      return true;
    }
    if (cmd === 'open') {
      if (!cursorItem) return setView('semana'), true; // an empty day: its week
      return openInCalendar(cursorItem, cursor.date);
    }
    if (cmd === 'complete' || cmd === 'toggle') return cursorItem ? (completeInCalendar(cursorItem), cursorItem.kind === 'task') : false;
    return false;
  };

  const dayCommand = (cmd: HomeCommand): boolean => {
    if (row === undefined) return false;
    if (row.kind === 'block') {
      if (!onToday) return false; // the routine's own keys are today's
      if (cmd === 'open') options.onStartBlock(row.id);
      else if (cmd === 'variant' && row.variants > 1) options.onNextVariant(row.id);
      else if (cmd === 'pick-variant' && row.variants > 1) options.onVariant(row.id);
      else if (cmd === 'postpone') options.onPostponeBlock(row.id);
      else return false;
      return true;
    }
    if (cmd === 'toggle' || cmd === 'complete') {
      if (row.done) return true;
      if (onToday) complete(row.id);
      else completeById(projectId(row.id), row.title);
    } else if (cmd === 'open') openMission(row);
    else if (cmd === 'postpone') options.onSchedule({ id: row.id, title: row.title, ...(row.time ? { time: row.time } : {}) });
    else return false;
    return true;
  };

  /** Shift+arrows: the selected task to the day before or after, or up or down in the day's order. */
  const moveCommand = (cmd: HomeCommand): boolean => {
    if (!entry || entry.kind !== 'task' || entry.done) return true; // nothing to move: the key is still Hoje's
    if (cmd === 'move-up' || cmd === 'move-down') {
      const ids = reorderTask(
        entries.filter((each) => each.kind === 'task').map((each) => each.id),
        entry.id,
        cmd === 'move-up' ? -1 : 1,
      );
      if (ids) writeOrder(cursor.date, ids, entry.id);
      return true;
    }
    moveToDay(entry, addDays(cursor.date, cmd === 'move-left' ? -1 : 1));
    return true;
  };

  const command = (cmd: HomeCommand): boolean => {
    if (ghost) return ghostCommand(cmd);
    if (follow !== undefined) setFollow(undefined);
    if (cmd === 'period-prev' || cmd === 'period-next') {
      setCursor({ date: shiftPeriod(cursor.date, view, cmd === 'period-prev' ? -1 : 1), index: 0 });
      return true;
    }
    if (cmd === 'remove') return goToday(), true; // R
    if (cmd === 'move-left' || cmd === 'move-right' || cmd === 'move-up' || cmd === 'move-down') return moveCommand(cmd);
    return view === 'semana' ? weekCommand(cmd) : view === 'mes' ? monthCommand(cmd) : dayCommand(cmd);
  };

  // --- the view ----------------------------------------------------------------------------

  const header = (period?: string) => <CalendarHeader view={view} {...(period ? { period } : {})} onView={setView} />;
  const pick = (next: { date: IsoDate; index: number }) => setCursor({ date: next.date, index: Math.max(0, next.index) });
  const ghostHint = ghost && (
    <p className="calendar__ghost-hint">
      {ghost.kind === 'scheduled' ? '⏳ agendar' : '📅 prazo'} · {dayLabel(ghost.date, today)} · <span>{ghost.title}</span>
    </p>
  );

  let render: (active: boolean) => ReactNode;
  if (view === 'semana' || (ghost && view === 'dia')) {
    const dates = view === 'semana' ? weekShown : [ghost!.date];
    const Week = options.weekGrid && view === 'semana' ? WeekGrid : WeekList;
    render = (active) => (
      <CalendarColumn active={active} header={header(view === 'semana' ? weekPeriod(dates) : undefined)}>
        {ghostHint}
        <Week dates={dates} itemsFor={(date) => itemsFor(date)} today={today} cursor={active && !ghost ? cursor : undefined} onPick={pick} onDrop={drop} />
      </CalendarColumn>
    );
  } else if (view === 'mes') {
    render = (active) => (
      <CalendarColumn active={active} header={header(monthPeriod(ghost?.date ?? cursor.date))}>
        {ghostHint}
        <MonthGrid
          weeks={monthShown}
          month={ghost?.date ?? cursor.date}
          itemsFor={(date) => itemsFor(date, false)}
          today={today}
          cursor={active && !ghost ? cursor : ghost ? { date: ghost.date, index: -1 } : undefined}
          onPick={pick}
          onOpenDay={(date) => {
            setViewState('semana');
            setCursor({ date, index: 0 });
          }}
          onDrop={drop}
        />
      </CalendarColumn>
    );
  } else {
    const details = (target: TodayRow | undefined): CardDetails | undefined => {
      if (target?.kind === 'block') {
        const block = blocks.find((candidate) => candidate.id === target.id);
        return block && { kind: 'quests', quests: blockQuests(block, questsById).map((quest) => ({ title: quest.title, done: quest.status === 'done' })) };
      }
      return target && options.detailsFor(projectId(target.id));
    };
    render = (active) => (
      <TodayColumn
        header={header(onToday ? undefined : dayLabel(cursor.date, today))}
        rows={rows}
        loading={onToday && agenda === 'loading' && blocks.length === 0}
        unavailable={agenda === undefined}
        isToday={onToday}
        hint={options.routineMissing ? 'Crie Prática/Rotinas.md para ver a rotina aqui.' : undefined}
        selected={active ? selected : -1}
        details={active ? details(row) : undefined}
        onSelect={(index) => setCursor((current) => (current.index === index ? current : { ...current, index }))}
        onOpen={(index) => {
          setCursor({ date: cursor.date, index });
          const target = rows[index];
          if (target?.kind === 'block') {
            if (onToday) options.onStartBlock(target.id);
          } else if (target) openMission(target);
        }}
        onComplete={(id) => (onToday ? complete(id) : completeById(projectId(id), rows.find((each) => each.id === id)?.title ?? ''))}
        onDrop={(cardId, due) => drop(cursor.date, cardId, due)}
      />
    );
  }

  const ghostLegend: Legend = [
    [['←', '→'], 'dia'],
    [['↑', '↓'], 'posição'],
    [['Shift', '↑', '↓'], 'semana'],
    [['Tab'], ghost?.kind === 'due' ? '📅 prazo (⏳ agendar)' : '⏳ agendar (📅 prazo)'],
    [['Enter'], 'gravar'],
    [['Esc'], 'cancelar'],
  ];
  const dayLegend =
    row?.kind === 'task' ? TASK_LEGEND : row?.kind === 'block' && row.variants < 2 ? BLOCK_LEGEND.filter(([, label]) => !label.includes('variante')) : BLOCK_LEGEND;

  const current = hhmm(now);
  const next = todayList.find((candidate) => (candidate.kind === 'block' ? candidate.now || candidate.time >= current : true));
  const calendar = view !== 'dia';
  const model: SectionModel = {
    id: 'hoje',
    label: 'HOJE',
    count: ghost ? 0 : view === 'semana' ? cursorItems.length : view === 'mes' ? monthShown.length : rows.length,
    selected: view === 'semana' ? cursor.index : view === 'mes' ? monthRow : selected,
    select: (index) => {
      if (view === 'semana') setCursor({ date: cursor.date, index: Math.max(0, Math.min(index, cursorItems.length - 1)) });
      else if (view === 'mes') {
        const week = monthShown[Math.max(0, Math.min(index, monthShown.length - 1))]!;
        setCursor({ date: week[monthShown[monthRow]!.indexOf(cursor.date)] ?? week[0]!, index: 0 });
      } else setCursor({ date: cursor.date, index });
    },
    render,
    summary: next ? (
      <>
        <span className="summary__title">
          {next.time && <span className="summary__time">{next.time}</span>} {next.kind === 'block' ? `Rotina · ${next.title}` : next.title}
        </span>
        <span className="summary__meta">{todayList.length === 1 ? '1 item hoje' : `${todayList.length} itens hoje`}</span>
      </>
    ) : (
      <span className="summary__meta">nada mais hoje</span>
    ),
    command,
    legend: ghost ? ghostLegend : view === 'semana' ? WEEK_LEGEND : view === 'mes' ? MONTH_LEGEND : dayLegend,
    modal: ghost !== undefined,
    grab: ghost !== undefined,
    title: {
      command: (cmd) => {
        if (cmd === 'remove') return goToday(), true;
        if (cmd !== 'period-prev' && cmd !== 'period-next') return false;
        setView(cycleView(view, cmd === 'period-prev' ? -1 : 1));
        return true;
      },
      legend: TITLE_LEGEND,
      click: goToday,
    },
    ...(calendar ? { width: CALENDAR_WIDTH } : {}),
  };

  /** D, W, M (global): this view, on the day already selected. */
  const showView = (next: CalendarView) => setView(next);

  /** What Q starts the creator's line with: the selected day, when it is still ahead. */
  const creatorText = () => creatorDateText(cursor.date, today);

  return { model, reload, place, placing: ghost?.cardId, showView, creatorText } as const;
}
