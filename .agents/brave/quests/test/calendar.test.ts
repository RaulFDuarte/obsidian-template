import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  creatorDateText, cycleView, dayItems, dayWithGhost, ghostSlotOn, ghostWrite, gridHours, isoWeek, localeFirstDay, mergeBlocks, minimalScroll,
  missionsOn, monthWeeks, moveGhost, orderTaskSlots, orderTasks, reorderTask, rowWeek, shiftMonth, shiftPeriod, startOfWeek, weekDates,
  type CalendarItem, type CalendarMission, type DayInput, type Ghost,
} from '../src/calendar.ts';
import { commandFor, globalFor } from '../src/sections.ts';
import { parseMission } from '../src/components/tempo/parser.ts';

const today = '2026-12-01'; // a Tuesday

const mission = (id: string, extra: Partial<CalendarMission> = {}): CalendarMission => ({ id, title: id, done: false, open: true, ...extra });
const titles = (items: readonly CalendarItem[]) => items.map((item) => (item.time ? `${item.time} ${item.title}` : item.title));

describe('views and dates', () => {
  it('Ctrl+←/→ on the heading cycles day, week, month, wrapping', () => {
    assert.equal(cycleView('dia', 1), 'semana');
    assert.equal(cycleView('mes', 1), 'dia');
    assert.equal(cycleView('dia', -1), 'mes');
  });

  it('the week starts on the given day', () => {
    assert.equal(startOfWeek(today, 0), '2026-11-29'); // Sunday
    assert.equal(startOfWeek(today, 1), '2026-11-30'); // Monday
    assert.equal(startOfWeek('2026-11-30', 1), '2026-11-30');
    assert.deepEqual(weekDates(today, 1), ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
  });

  it('the locale says where the week starts (pt-BR: Sunday, de-DE: Monday)', () => {
    assert.equal(localeFirstDay('pt-BR'), 0);
    assert.equal(localeFirstDay('de-DE'), 1);
    assert.equal(localeFirstDay('???'), 0);
  });

  it('a month is the weeks that cover it', () => {
    const weeks = monthWeeks(today, 1);
    assert.equal(weeks.length, 5); // December 2026 from Monday Nov 30 to Sunday Jan 3
    assert.equal(weeks[0]![0], '2026-11-30');
    assert.equal(weeks.at(-1)!.at(-1), '2027-01-03');
    assert.equal(monthWeeks('2026-02-10', 0).length, 4); // February 2026 starts on a Sunday and has 28 days
    assert.equal(monthWeeks('2026-08-10', 0).length, 6);
  });

  it('ISO week numbers, also across the year', () => {
    assert.equal(isoWeek('2026-12-01'), 49);
    assert.equal(isoWeek('2027-01-01'), 53); // a Friday of 2026's last week
    assert.equal(isoWeek('2026-01-01'), 1);
    assert.equal(rowWeek(weekDates('2026-12-01', 0)), 49); // a Sunday-first row: its Monday's week
  });

  it('Shift+←/→ in the month keep the day, clamped to the month', () => {
    assert.equal(shiftMonth('2026-01-31', 1), '2026-02-28');
    assert.equal(shiftMonth('2026-12-15', 1), '2027-01-15');
    assert.equal(shiftMonth('2026-01-15', -1), '2025-12-15');
  });
});

describe("a day's items", () => {
  const blocks = [
    { id: 'manha', title: 'Manhã', time: '07:30' },
    { id: 'almoco', title: 'Almoço', time: '12:00' },
  ];

  it('missions by ⏳ or 📅 (once when both), done ones only by ⏳', () => {
    const items = missionsOn(today, [
      mission('a', { scheduled: today }),
      mission('b', { due: today }),
      mission('c', { scheduled: today, due: today }),
      mission('d', { scheduled: today, done: true, open: false }),
      mission('e', { due: today, done: true, open: false }),
      mission('f', { scheduled: '2026-12-02' }),
    ]);
    assert.deepEqual(items.map((item) => [item.id, item.scheduled, item.due, item.done]), [
      ['a', true, false, false],
      ['b', false, true, false],
      ['c', true, true, false],
      ['d', true, false, true],
    ]);
  });

  it("tasks follow the day's manual order, then time, then as given", () => {
    const tasks = missionsOn(today, [
      mission('a', { scheduled: today }),
      mission('b', { scheduled: today, time: '14:30' }),
      mission('c', { scheduled: today, time: '09:00' }),
      mission('d', { scheduled: today }),
    ]);
    assert.deepEqual(orderTasks(tasks, ['d']).map((task) => task.id), ['d', 'c', 'b', 'a']);
  });

  it('blocks fall in by time; an untimed task keeps the time of the one before it', () => {
    const tasks = orderTasks(
      missionsOn(today, [mission('terapia', { scheduled: today }), mission('Dentista', { scheduled: today, time: '09:00' }), mission('ligar', { scheduled: today })]),
      ['Dentista', 'ligar', 'terapia']
    );
    assert.deepEqual(titles(mergeBlocks(tasks, blocks)), ['07:30 Manhã', '09:00 Dentista', 'ligar', 'terapia', '12:00 Almoço']);
    assert.deepEqual(titles(mergeBlocks([], blocks)), ['07:30 Manhã', '12:00 Almoço']);
  });

  it('dayItems puts it together (the month leaves the routine out)', () => {
    const input: DayInput = { missions: [mission('x', { scheduled: today, time: '13:00' })], blocks, order: {} };
    assert.deepEqual(titles(dayItems(today, input)), ['07:30 Manhã', '12:00 Almoço', '13:00 x']);
    assert.deepEqual(titles(dayItems(today, input, false)), ['13:00 x']);
  });
});

describe('the ghost', () => {
  const input: DayInput = {
    missions: [mission('a', { scheduled: today }), mission('b', { scheduled: today }), mission('m'), mission('z', { scheduled: '2026-12-02' })],
    blocks: [{ id: 'manha', title: 'Manhã', time: '07:30' }],
    order: { [today]: ['b', 'a'] },
  };
  const ghost: Ghost = { id: 'm', title: 'Tarefa', date: today, slot: ghostSlotOn(today, input, 'm'), kind: 'scheduled' };

  it('starts at the end of the day and shows in its slot', () => {
    assert.equal(ghost.slot, 2);
    assert.deepEqual(titles(dayWithGhost(today, input, ghost, false)), ['b', 'a', 'Tarefa']);
    assert.equal(dayWithGhost(today, input, ghost).find((item) => item.kind === 'ghost')?.scheduled, true);
    assert.deepEqual(titles(dayWithGhost('2026-12-02', input, ghost)), ['z', '07:30 Manhã']);
  });

  it('↑/↓ move it among the tasks, clamped', () => {
    const up = moveGhost(moveGhost(moveGhost(ghost, input, 'up', today), input, 'up', today), input, 'up', today);
    assert.equal(up.slot, 0);
    assert.deepEqual(titles(dayWithGhost(today, input, up, false)), ['Tarefa', 'b', 'a']);
    assert.equal(moveGhost(ghost, input, 'down', today).slot, 2);
  });

  it('←/→ walk the days (never before today), Shift+↑/↓ a week, landing at the end of the day', () => {
    const next = moveGhost(ghost, input, 'right', today);
    assert.deepEqual([next.date, next.slot], ['2026-12-02', 1]);
    assert.equal(moveGhost(ghost, input, 'left', today), ghost);
    assert.equal(moveGhost(ghost, input, 'week-down', today).date, '2026-12-08');
  });

  it('Tab switches ⏳ and 📅', () => {
    const due = moveGhost(ghost, input, 'switch', today);
    assert.equal(due.kind, 'due');
    assert.equal(moveGhost(due, input, 'switch', today).kind, 'scheduled');
  });

  it("Enter writes the date field and the day's order with the mission in its place", () => {
    assert.deepEqual(ghostWrite({ ...ghost, slot: 1 }, input), { field: 'data', date: today, order: ['b', 'm', 'a'] });
    assert.deepEqual(ghostWrite({ ...ghost, kind: 'due', date: '2026-12-02', slot: 0 }, input), { field: 'prazo', date: '2026-12-02', order: ['m', 'z'] });
  });

  it('a mission already on the day is not counted twice', () => {
    const moving: Ghost = { id: 'a', title: 'a', date: today, slot: ghostSlotOn(today, input, 'a'), kind: 'scheduled' };
    assert.equal(moving.slot, 1);
    assert.deepEqual(ghostWrite({ ...moving, slot: 0 }, input).order, ['a', 'b']);
  });
});

describe('layout', () => {
  it('the hour grid widens to fit every timed item', () => {
    assert.deepEqual(gridHours([]), [7, 22]);
    assert.deepEqual(gridHours(['05:30', '23:15']), [5, 24]);
  });

  it('the mosaic scrolls only as much as it takes to show the section whole', () => {
    assert.equal(minimalScroll(0, 1000, 100, 400, 24), 0);
    assert.equal(minimalScroll(0, 1000, 900, 1300, 24), 324);
    assert.equal(minimalScroll(0, 1000, -200, 100, 24), -224);
    // wider than the view: its left edge lines up with the view's
    assert.equal(minimalScroll(0, 1000, 500, 2000, 24), 476);
  });
});

describe('the selected day', () => {
  it('Ctrl+←/→ moves it a day, a week or a month by the view', () => {
    assert.equal(shiftPeriod('2026-12-01', 'dia', 1), '2026-12-02');
    assert.equal(shiftPeriod('2026-12-01', 'dia', -1), '2026-11-30');
    assert.equal(shiftPeriod('2026-12-01', 'semana', 1), '2026-12-08');
    assert.equal(shiftPeriod('2026-12-01', 'semana', -1), '2026-11-24');
    assert.equal(shiftPeriod('2026-01-31', 'mes', 1), '2026-02-28');
    assert.equal(shiftPeriod('2026-12-15', 'mes', -1), '2026-11-15');
  });

  it('Q with a future day selected starts the line with that day, one the parser reads back', () => {
    assert.equal(creatorDateText('2026-12-21', today), '21/12 ');
    assert.equal(creatorDateText('2027-12-25', today), '25/12/2027 ');
    assert.equal(creatorDateText('2026-12-05', today), '05/12 ');
    for (const date of ['2026-12-21', '2027-01-03', '2027-12-25']) {
      assert.equal(parseMission(`${creatorDateText(date, today)}Dentista`, { today, areas: [] }).scheduled, date);
    }
  });

  it('Q on today or on a past day starts with an empty line', () => {
    assert.equal(creatorDateText(today, today), '');
    assert.equal(creatorDateText('2026-11-20', today), '');
  });
});

describe('moving a task in the day', () => {
  it('Shift+↑/↓ swaps it with the neighbour task and stops at the edges', () => {
    assert.deepEqual(reorderTask(['a', 'b', 'c'], 'b', -1), ['b', 'a', 'c']);
    assert.deepEqual(reorderTask(['a', 'b', 'c'], 'b', 1), ['a', 'c', 'b']);
    assert.equal(reorderTask(['a', 'b', 'c'], 'a', -1), undefined);
    assert.equal(reorderTask(['a', 'b', 'c'], 'c', 1), undefined);
    assert.equal(reorderTask(['a'], 'zz', 1), undefined);
  });

  it('the manual order refills the task slots and leaves the routine blocks where they are', () => {
    const rows = [
      { block: 'Manhã' },
      { task: 'a' },
      { block: 'Almoço' },
      { task: 'b' },
      { task: 'c' },
    ];
    const id = (row: { task?: string }) => row.task;
    const names = (list: typeof rows) => list.map((row) => ('block' in row ? row.block : row.task));
    assert.deepEqual(names(orderTaskSlots(rows, id, [])), ['Manhã', 'a', 'Almoço', 'b', 'c']);
    assert.deepEqual(names(orderTaskSlots(rows, id, ['c', 'a', 'b'])), ['Manhã', 'c', 'Almoço', 'a', 'b']);
    // Tasks the order doesn't name come after the ones it does, as they were.
    assert.deepEqual(names(orderTaskSlots(rows, id, ['b'])), ['Manhã', 'b', 'Almoço', 'a', 'c']);
  });

  it('a task moved to another day is last in that day, after the manual order', () => {
    const input: DayInput = {
      missions: [mission('a', { scheduled: '2026-12-02' }), mission('b', { scheduled: '2026-12-02' }), mission('x', { scheduled: '2026-12-01' })],
      blocks: [],
      order: { '2026-12-02': ['b', 'a'] },
    };
    const target = dayItems('2026-12-02', input, false).map((item) => item.id);
    assert.deepEqual([...target.filter((id) => id !== 'x'), 'x'], ['b', 'a', 'x']);
  });
});

describe('global keys', () => {
  const key = (k: string, shiftKey = false, ctrlKey = false) => ({ key: k, shiftKey, ctrlKey }) as KeyboardEvent;
  it('Ctrl+←/→ are the period keys, Shift+arrows move, and Ctrl never reaches the letters', () => {
    assert.equal(commandFor(key('ArrowLeft', false, true)), 'period-prev');
    assert.equal(commandFor(key('ArrowRight', false, true)), 'period-next');
    assert.equal(commandFor(key('ArrowRight', true)), 'move-right');
    assert.equal(commandFor(key('r', false, true)), undefined);
    assert.equal(globalFor(key('d', false, true)), undefined);
  });

  it('map Q, D, W/S, M, P, O and /, and leave Shift+letter alone', () => {
    assert.deepEqual(['q', 'd', 'w', 's', 'M', 'p', 'n'].map((k) => globalFor(key(k))), ['create', 'day', 'week', 'week', 'month', 'projects', 'notes']);
    assert.equal(globalFor(key('/', true)), 'palette');
    assert.equal(globalFor(key('Q', true)), undefined);
    assert.equal(globalFor(key('a')), undefined);
  });
});
