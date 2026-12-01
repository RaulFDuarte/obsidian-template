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
 * The HOJE heading is selectable: Shift+←/→ there switch day, week, month.
 *
 * The ghost: Shift+→ on a Missões card (App calls `place`) brings a copy of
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
  cycleView,
  dayItems,
  dayWithGhost,
  ghostSlotOn,
  ghostWrite,
  monthWeeks,
  moveGhost,
  shiftMonth,
  VIEWS,
  weekDates,
  type CalendarItem,
  type CalendarView,
  type DayInput,
  type Ghost,
} from './calendar.ts';
import { addDays, dayLabel, type IsoDate } from './components/tempo/datas.ts';
import { loadCalendarView, saveCalendarView } from './storage.ts';
import type { HomeCommand, Legend, SectionModel } from './sections.ts';

const hhmm = (date: Date) => `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;

/** Columns the week and the month take in the mosaic (the day keeps the config's width). */
export const CALENDAR_WIDTH = 8;

/** Blocks and agenda in one list, by time; untimed tasks at `now` (overdue ones first). */
export function todayRows(blocks: readonly Block[], questsById: ReadonlyMap<string, Quest>, agenda: readonly AgendaItem[], now: Date): TodayRow[] {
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
  return rows.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)).map(({ key: _key, ...row }) => row);
}

/** A block's quests of the active variant (waiting ones left out). */
const blockQuests = (block: Block, questsById: ReadonlyMap<string, Quest>) =>
  getActiveVariant(block)
    .questIds.map((id) => questsById.get(id))
    .filter((quest): quest is Quest => quest !== undefined && quest.status !== 'waiting');

/** An agenda or Missões task id ("t-<id>") as the projetos id. */
export const projectId = (id: string) => id.replace(/^t-/, '');

const BLOCK_LEGEND: Legend = [
  [['↑', '↓'], 'escolher'],
  [['Enter'], 'iniciar'],
  [['A'], 'adiar'],
  [['V'], 'variante'],
];
const TASK_LEGEND: Legend = [
  [['↑', '↓'], 'escolher'],
  [['Enter'], 'abrir missão'],
  [['C'], 'concluir'],
  [['A'], 'adiar'],
];

const TITLE_LEGEND: Legend = [
  [['Shift', '←', '→'], 'dia · semana · mês'],
  [['↓'], 'itens'],
];

const WEEK_LEGEND: Legend = [
  [['←', '→'], 'dia'],
  [['↑', '↓'], 'escolher'],
  [['Shift', '←', '→'], 'semana'],
  [['C'], 'concluir'],
];

const MONTH_LEGEND: Legend = [
  [['←', '→'], 'dia'],
  [['↑', '↓'], 'semana'],
  [['Shift', '←', '→'], 'mês'],
  [['Enter'], 'abrir a semana'],
];

/** The ghost plus the Missões card it came from (which leaves the column once it lands). */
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
  /** A Missões card as a mission of Projetos (the ghost and drops need its projetos id). */
  resolveCard: (cardId: string) => { id: string; title: string } | undefined;
  /** The ghost landed: the card leaves Missões. */
  onPlaced: (cardId: string) => void;
  /** What a selected task shows when it grows (by projetos id). */
  detailsFor: (missionId: string) => CardDetails | undefined;
  onStartBlock: (blockId: string) => void;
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
  const [selected, setSelected] = useState(0);
  const [now, setNow] = useState(() => new Date());
  const [view, setViewState] = useState<CalendarView>(() => loadCalendarView(VIEWS, 'dia'));
  /** Week and month: the day and the item the keyboard is on. */
  const [cursor, setCursor] = useState<{ date: IsoDate; index: number }>({ date: today, index: 0 });
  const [ghost, setGhost] = useState<Placing>();

  const setView = (next: CalendarView) => {
    setViewState(next);
    saveCalendarView(next);
  };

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

  const rows = todayRows(blocks, questsById, Array.isArray(agenda) ? agenda : [], now);
  const row = rows[Math.min(selected, rows.length - 1)];
  const loaded = projects !== 'loading' && projects !== undefined ? projects : undefined;
  const input: DayInput = {
    missions: loaded?.missions ?? [],
    blocks: blocks.map((block) => ({ id: block.id, title: block.label, time: block.scheduledStart })),
    order: loaded?.order ?? {},
  };
  const itemsFor = (date: IsoDate, withBlocks = true): CalendarItem[] =>
    ghost ? dayWithGhost(date, input, ghost, withBlocks) : dayItems(date, input, withBlocks);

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

  const completeInCalendar = (item: CalendarItem) => {
    if (item.kind !== 'task' || item.done || !loaded) return;
    options.setProjects({ ...loaded, missions: loaded.missions.map((m) => (m.id === item.id ? { ...m, done: true, open: false } : m)) });
    void completeMission(item.id).then((result) => {
      if (!result.ok) onNotice(`Não consegui concluir "${item.title}": ${result.warnings.join(' ')}`);
      options.reloadProjects();
      reload();
    });
  };

  /** Enter on a calendar item: a block today starts it; a task that is a group today opens it. */
  const openInCalendar = (item: CalendarItem, date: IsoDate) => {
    if (item.kind === 'block') {
      if (date !== today) return false;
      options.onStartBlock(item.id);
      return true;
    }
    const inAgenda = Array.isArray(agenda) ? agenda.find((other) => projectId(other.id) === item.id) : undefined;
    if (!inAgenda?.group) return false;
    options.onOpenMission(inAgenda.group, inAgenda.title);
    return true;
  };

  /** Writes where the ghost is: ⏳ or 📅, then the day's order. The card leaves Missões at once. */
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

  /** Shift+→ on a Missões card: its ghost starts today, at the end of the day. */
  const place = (cardId: string) => {
    const mission = options.resolveCard(cardId);
    if (!loaded || !mission) return onNotice('Não achei esta missão no Projetos para levar ao calendário.');
    onNotice(undefined);
    setGhost({ ...mission, cardId, date: today, slot: ghostSlotOn(today, input, mission.id), kind: 'scheduled' });
  };

  /** A card dropped on a day (the mouse side of the ghost): lands at the end of that day. */
  const drop = (date: IsoDate, cardId: string, due: boolean) => {
    const mission = options.resolveCard(cardId);
    if (!loaded || !mission) return onNotice('Não achei esta missão no Projetos para levar ao calendário.');
    if (date < today) return onNotice('Esse dia já passou.');
    land({ ...mission, cardId, date, slot: ghostSlotOn(date, input, mission.id), kind: due ? 'due' : 'scheduled' });
  };

  // --- what the keys do ---------------------------------------------------------------

  const weekShown = weekDates(ghost?.date ?? cursor.date, options.firstDay);
  const monthShown = monthWeeks(ghost?.date ?? cursor.date, options.firstDay);
  const monthRow = Math.max(0, monthShown.findIndex((week) => week.includes(cursor.date)));
  const cursorItems = itemsFor(cursor.date, view !== 'mes');
  const cursorItem = cursorItems[Math.min(cursor.index, cursorItems.length - 1)];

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
    const at = weekShown.indexOf(cursor.date);
    if (cmd === 'left' || cmd === 'right') {
      const next = weekShown[at + (cmd === 'left' ? -1 : 1)];
      if (next === undefined) return false; // the edge: on to the next section
      setCursor({ date: next, index: Math.max(0, Math.min(cursor.index, itemsFor(next).length - 1)) });
      return true;
    }
    if (cmd === 'move-left' || cmd === 'move-right') {
      setCursor({ date: addDays(cursor.date, cmd === 'move-left' ? -7 : 7), index: 0 });
      return true;
    }
    if (!cursorItem) return false;
    if (cmd === 'open') return openInCalendar(cursorItem, cursor.date);
    if (cmd === 'complete' || cmd === 'toggle') return completeInCalendar(cursorItem), cursorItem.kind === 'task';
    if (cmd === 'variant' && cursorItem.kind === 'block' && cursor.date === today) return options.onVariant(cursorItem.id), true;
    return false;
  };

  const monthCommand = (cmd: HomeCommand): boolean => {
    const week = monthShown[monthRow]!;
    const at = week.indexOf(cursor.date);
    if (cmd === 'left' || cmd === 'right') {
      const next = week[at + (cmd === 'left' ? -1 : 1)];
      if (next === undefined) return false;
      setCursor({ date: next, index: 0 });
      return true;
    }
    if (cmd === 'move-left' || cmd === 'move-right') {
      setCursor({ date: shiftMonth(cursor.date, cmd === 'move-left' ? -1 : 1), index: 0 });
      return true;
    }
    if (cmd === 'open') {
      setView('semana');
      setCursor({ date: cursor.date, index: 0 });
      return true;
    }
    return false;
  };

  const dayCommand = (cmd: HomeCommand): boolean => {
    if (row === undefined) return false;
    if (row.kind === 'block') {
      if (cmd === 'open') options.onStartBlock(row.id);
      else if (cmd === 'variant' && row.variants > 1) options.onVariant(row.id);
      else if (cmd === 'postpone') options.onPostponeBlock(row.id);
      else return false;
      return true;
    }
    if (cmd === 'toggle' || cmd === 'complete') complete(row.id);
    else if (cmd === 'open') openMission(row);
    else if (cmd === 'postpone') options.onSchedule({ id: row.id, title: row.title, ...(row.time ? { time: row.time } : {}) });
    else return false;
    return true;
  };

  const command = (cmd: HomeCommand): boolean =>
    ghost ? ghostCommand(cmd) : view === 'semana' ? weekCommand(cmd) : view === 'mes' ? monthCommand(cmd) : dayCommand(cmd);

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
          cursor={active && !ghost ? cursor.date : ghost?.date}
          onPick={(date) => setCursor({ date, index: 0 })}
          onOpenDay={(date) => {
            setView('semana');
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
        header={header()}
        rows={rows}
        loading={agenda === 'loading' && blocks.length === 0}
        unavailable={agenda === undefined}
        hint={options.routineMissing ? 'Crie Prática/Rotinas.md para ver a rotina aqui.' : undefined}
        selected={active ? selected : -1}
        details={active ? details(row) : undefined}
        onSelect={setSelected}
        onOpen={(index) => {
          setSelected(index);
          const target = rows[index];
          if (target?.kind === 'block') options.onStartBlock(target.id);
          else if (target) openMission(target);
        }}
        onComplete={complete}
        onDrop={(cardId, due) => drop(today, cardId, due)}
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
    row?.kind === 'task' ? TASK_LEGEND : row?.kind === 'block' && row.variants < 2 ? BLOCK_LEGEND.filter(([keys]) => keys[0] !== 'V') : BLOCK_LEGEND;

  const current = hhmm(now);
  const next = rows.find((candidate) => (candidate.kind === 'block' ? candidate.now || candidate.time >= current : true));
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
      } else setSelected(index);
    },
    render,
    summary: next ? (
      <>
        <span className="summary__title">
          {next.time && <span className="summary__time">{next.time}</span>} {next.kind === 'block' ? `Rotina · ${next.title}` : next.title}
        </span>
        <span className="summary__meta">{rows.length === 1 ? '1 item hoje' : `${rows.length} itens hoje`}</span>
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
        if (cmd !== 'move-left' && cmd !== 'move-right') return false;
        setView(cycleView(view, cmd === 'move-left' ? -1 : 1));
        return true;
      },
      legend: TITLE_LEGEND,
      click: () => setView(cycleView(view, 1)),
    },
    ...(calendar ? { width: CALENDAR_WIDTH } : {}),
  };

  /** D, W, M (global): this view, the keyboard on today. */
  const showView = (next: CalendarView) => {
    setView(next);
    setCursor({ date: today, index: 0 });
  };

  return { model, reload, place, placing: ghost?.cardId, showView } as const;
}
