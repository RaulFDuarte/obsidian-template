import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  dayStripLegend, defaultSlot, followWindow, initDayStrip, reduceDayStrip, stripWindow, suggestTime,
  type DayItem, type DayStripContext, type DayStripInput, type DayStripOutcome, type DayStripState,
} from '../src/components/tempo/dayStrip.ts';
import {
  addDays, addMonths, dayLabel, daysBetween, firstOfNextMonth, formatDuration, fromMinutes, isValidDate,
  nextMonday, nextWeekday, toMinutes, weekday,
} from '../src/components/tempo/datas.ts';

const today = '2026-12-01'; // a Tuesday
const friday: DayItem[] = [
  { id: 'manha', label: 'Manhã', kind: 'routine', time: '07:00', end: '09:00' },
  { id: 'dentista', label: 'Dentista', kind: 'mission', time: '14:30' },
  { id: 'ler', label: 'Ler artigo', kind: 'task' },
];
const ctx = (extra: Partial<DayStripContext> = {}): DayStripContext => ({ today, min: today, items: [], ...extra });
const key = (k: string, extra: { shift?: boolean; repeat?: boolean } = {}): DayStripInput => ({ type: 'key', key: k, ...extra });

function run(state: DayStripState, context: DayStripContext, ...inputs: DayStripInput[]): DayStripOutcome {
  let outcome: DayStripOutcome = { state, handled: true };
  for (const input of inputs) outcome = reduceDayStrip(outcome.state, input, context);
  return outcome;
}

describe('datas', () => {
  it('weekday and day arithmetic across months and years', () => {
    assert.equal(weekday('2026-12-01'), 2);
    assert.equal(weekday('2027-01-03'), 0);
    assert.equal(addDays('2026-12-31', 1), '2027-01-01');
    assert.equal(addDays('2028-03-01', -1), '2028-02-29');
    assert.equal(daysBetween('2026-12-01', '2027-01-01'), 31);
  });

  it('next weekday is strictly after today', () => {
    assert.equal(nextWeekday(today, 2), '2026-12-08');
    assert.equal(nextWeekday(today, 3), '2026-12-02');
    assert.equal(nextMonday('2026-12-06'), '2026-12-07');
    assert.equal(nextMonday('2026-12-07'), '2026-12-14');
  });

  it('months clamp to the last day', () => {
    assert.equal(addMonths('2027-01-31', 1), '2027-02-28');
    assert.equal(addMonths('2026-12-15', 1), '2027-01-15');
    assert.equal(addMonths('2026-12-15', -12), '2025-12-15');
    assert.equal(firstOfNextMonth('2026-12-15'), '2027-01-01');
    assert.equal(isValidDate(2027, 2, 29), false);
    assert.equal(isValidDate(2028, 2, 29), true);
  });

  it('minutes and labels', () => {
    assert.equal(toMinutes('14:30'), 870);
    assert.equal(fromMinutes(870), '14:30');
    assert.equal(fromMinutes(-5), '23:55');
    assert.equal(fromMinutes(1440), '00:00');
    assert.equal(dayLabel(today, today), 'hoje');
    assert.equal(dayLabel('2026-12-02', today), 'amanhã');
    assert.equal(dayLabel('2026-12-04', today), 'sex 4');
    assert.equal(formatDuration(45), '45 min');
    assert.equal(formatDuration(60), '1 h');
    assert.equal(formatDuration(135), '2 h 15 min');
  });
});

describe('stripWindow', () => {
  it('centers the chosen day', () => {
    assert.deepEqual(stripWindow('2026-12-10', 5), ['2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12']);
  });

  it('starts at min when centering would show the past', () => {
    assert.deepEqual(stripWindow('2026-12-02', 5, today), ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05']);
  });

  it('runs on across months', () => {
    const days = stripWindow('2026-12-31', 3);
    assert.deepEqual(days, ['2026-12-30', '2026-12-31', '2027-01-01']);
  });
});

describe('followWindow', () => {
  const start = '2026-12-01'; // window 01..09 (9 days)

  it('stays put while the day is inside with a day to spare', () => {
    assert.equal(followWindow(start, '2026-12-02', 9), start);
    assert.equal(followWindow(start, '2026-12-08', 9), start);
  });

  it('moves just enough at the edges', () => {
    assert.equal(followWindow(start, '2026-12-09', 9), '2026-12-02');
    assert.equal(followWindow(start, '2026-12-16', 9), '2026-12-09'); // a week jump: day lands second to last
    assert.equal(followWindow(start, '2026-12-01', 9), '2026-11-30');
  });

  it('never starts before min', () => {
    assert.equal(followWindow(start, '2026-12-01', 9, '2026-12-01'), '2026-12-01');
  });
});

describe('defaultSlot and suggestTime', () => {
  it('slot goes before the first item later than the time, else at the end', () => {
    assert.equal(defaultSlot(friday), 3);
    assert.equal(defaultSlot(friday, '10:00'), 1);
    assert.equal(defaultSlot(friday, '06:00'), 0);
    assert.equal(defaultSlot(friday, '18:00'), 3);
    assert.equal(defaultSlot([]), 0);
  });

  it('time after the item above the slot: its end, or its time + 30', () => {
    assert.equal(suggestTime(friday, 1, '2026-12-04', today), '09:00');
    assert.equal(suggestTime(friday, 2, '2026-12-04', today), '15:00');
    assert.equal(suggestTime(friday, 3, '2026-12-04', today), '15:00'); // "Ler artigo" has no time
    assert.equal(suggestTime([], 0, '2026-12-04', today), '09:00');
  });

  it('on today never before now (rounded up to 5 min), and never past 23:55', () => {
    assert.equal(suggestTime([], 0, today, today, '16:42'), '16:45');
    assert.equal(suggestTime([], 0, '2026-12-02', today, '16:42'), '09:00');
    assert.equal(suggestTime([{ id: 'x', label: 'x', kind: 'mission', time: '23:50' }], 1, '2026-12-02', today), '23:55');
  });
});

describe('reduceDayStrip: level 0 (dia)', () => {
  const start = initDayStrip({ date: today });

  it('←/→ walk one day, Shift a week, never before min', () => {
    assert.equal(run(start, ctx(), key('ArrowRight'), key('ArrowRight')).state.date, '2026-12-03');
    assert.equal(run(start, ctx(), key('ArrowRight', { shift: true })).state.date, '2026-12-08');
    assert.equal(run(start, ctx(), key('ArrowLeft')).state.date, today);
    assert.equal(run(start, ctx({ min: undefined }), key('ArrowLeft')).state.date, '2026-11-30');
  });

  it('is endless: a year of weeks ahead', () => {
    const steps = Array<DayStripInput>(52).fill(key('ArrowRight', { shift: true }));
    assert.equal(run(start, ctx(), ...steps).state.date, '2027-11-30');
  });

  it('Home goes back to the first allowed day', () => {
    assert.equal(run(start, ctx(), key('ArrowRight', { shift: true }), key('Home')).state.date, today);
  });

  it('mouse: pick a day, scroll days', () => {
    assert.equal(run(start, ctx(), { type: 'pick-day', date: '2026-12-20' }).state.date, '2026-12-20');
    assert.equal(run(start, ctx(), { type: 'pick-day', date: '2026-11-20' }).state.date, today);
    assert.equal(run(start, ctx(), { type: 'scroll-days', days: 3 }).state.date, '2026-12-04');
  });

  it('Enter saves just the day, keeping the item’s time', () => {
    const outcome = run(start, ctx({ time: '10:00' }), key('ArrowRight'), key('Enter'));
    assert.deepEqual(outcome.done, { type: 'commit', result: { date: '2026-12-02', time: '10:00' } });
  });

  it('Esc cancels', () => {
    assert.deepEqual(run(start, ctx(), key('Escape')).done, { type: 'cancel' });
  });

  it('other keys are not handled', () => {
    assert.equal(run(start, ctx(), key('ArrowUp')).handled, false);
    assert.equal(run(start, ctx(), key('q')).handled, false);
  });
});

describe('reduceDayStrip: level 1 (ordem)', () => {
  const onFriday = initDayStrip({ date: '2026-12-04' });
  const c = ctx({ items: friday });

  it('↓ enters with the slot at its default place', () => {
    const { state } = run(onFriday, ctx({ items: friday, time: '10:00' }), key('ArrowDown'));
    assert.equal(state.level, 1);
    assert.equal(state.slot, 1);
  });

  it('↑/↓ move the slot; ↑ above the first goes back to level 0', () => {
    let { state } = run(onFriday, c, key('ArrowDown')); // slot 3 (end)
    state = run(state, c, key('ArrowUp'), key('ArrowUp')).state;
    assert.equal(state.slot, 1);
    state = run(state, c, key('ArrowUp')).state;
    assert.equal(state.slot, 0);
    state = run(state, c, key('ArrowUp')).state;
    assert.equal(state.level, 0);
  });

  it('Enter saves day and position with its neighbours', () => {
    const outcome = run(onFriday, c, key('ArrowDown'), key('ArrowUp'), key('ArrowUp'), key('Enter'));
    assert.deepEqual(outcome.done, {
      type: 'commit',
      result: { date: '2026-12-04', position: { index: 1, afterId: 'manha', beforeId: 'dentista' } },
    });
  });

  it('position at the ends has one neighbour; an empty day has none', () => {
    const top = run(onFriday, ctx({ items: friday, time: '06:00' }), key('ArrowDown'), key('Enter'));
    assert.deepEqual(top.done, { type: 'commit', result: { date: '2026-12-04', time: '06:00', position: { index: 0, beforeId: 'manha' } } });
    const end = run(onFriday, c, key('ArrowDown'), key('Enter'));
    assert.deepEqual(end.done, { type: 'commit', result: { date: '2026-12-04', position: { index: 3, afterId: 'ler' } } });
    const empty = run(onFriday, ctx(), key('ArrowDown'), key('Enter'));
    assert.deepEqual(empty.done, { type: 'commit', result: { date: '2026-12-04', position: { index: 0 } } });
  });

  it('Esc goes back to level 0, and then Enter saves no position', () => {
    const outcome = run(onFriday, c, key('ArrowDown'), key('Escape'));
    assert.equal(outcome.state.level, 0);
    assert.equal(outcome.done, undefined);
    assert.deepEqual(run(outcome.state, c, key('Enter')).done, { type: 'commit', result: { date: '2026-12-04' } });
  });

  it('mouse: a click on the list moves the slot there', () => {
    assert.deepEqual(run(onFriday, c, { type: 'pick-slot', index: 2 }).state, { level: 1, date: '2026-12-04', slot: 2 });
    assert.equal(run(onFriday, c, { type: 'pick-slot', index: 9 }).state.slot, 3);
  });

  it('changing the day from level 0 resets the slot', () => {
    const { state } = run(onFriday, c, key('ArrowDown'), key('Escape'), key('ArrowRight'));
    assert.deepEqual(state, { level: 0, date: '2026-12-05', slot: 0 });
  });
});

describe('reduceDayStrip: level 2 (hora)', () => {
  const onFriday = initDayStrip({ date: '2026-12-04' });
  const c = ctx({ items: friday });

  it('↓ past the last position opens the dial on the suggested time', () => {
    const { state } = run(onFriday, c, key('ArrowDown'), key('ArrowDown'));
    assert.equal(state.level, 2);
    assert.equal(state.dial?.mode, 'absolute');
    assert.equal(state.dial?.value, toMinutes('15:00'));
  });

  it('→ opens the dial from any position; the dial starts on the item’s own time if it has one', () => {
    const { state } = run(onFriday, ctx({ items: friday, time: '10:00' }), key('ArrowDown'), key('ArrowRight'));
    assert.equal(state.level, 2);
    assert.equal(state.slot, 1);
    assert.equal(state.dial?.value, toMinutes('10:00'));
  });

  it('the dial takes the keys; Enter saves day, position and time', () => {
    const outcome = run(
      onFriday, c,
      key('ArrowDown'), key('ArrowUp'), key('ArrowRight'), // slot 2, dial at 15:00 (hour selected)
      key('ArrowRight'), key('ArrowUp'), key('ArrowUp'), // minute selected, 15:10
      key('ArrowLeft'), key('ArrowDown'), // hour selected, 14:10
      key('Enter'),
    );
    assert.deepEqual(outcome.done, {
      type: 'commit',
      result: { date: '2026-12-04', time: '14:10', position: { index: 2, afterId: 'dentista', beforeId: 'ler' } },
    });
  });

  it('←/→ in the dial select hour and minute, ↑/↓ turn it instead of moving the slot', () => {
    const { state } = run(onFriday, c, key('ArrowDown'), key('ArrowRight'), key('ArrowLeft'));
    assert.equal(state.level, 2);
    assert.equal(state.dial?.focus, 'hour');
  });

  it('Esc drops the time turned there and goes back to level 1', () => {
    let outcome = run(onFriday, ctx({ items: friday, time: '10:00' }), key('ArrowDown'), key('ArrowRight'), key('ArrowUp'), key('Escape'));
    assert.equal(outcome.state.level, 1);
    assert.equal(outcome.state.dial, undefined);
    outcome = run(outcome.state, ctx({ items: friday, time: '10:00' }), key('Enter'));
    assert.deepEqual(outcome.done, {
      type: 'commit',
      result: { date: '2026-12-04', time: '10:00', position: { index: 1, afterId: 'manha', beforeId: 'dentista' } },
    });
  });

  it('mouse: open-dial from level 0 places the slot by default first', () => {
    const { state } = run(onFriday, c, { type: 'open-dial' });
    assert.equal(state.level, 2);
    assert.equal(state.slot, 3);
  });

  it('mouse on the dial goes through to it, and only at level 2', () => {
    assert.equal(run(onFriday, c, { type: 'dial', input: { type: 'wheel', steps: 1, side: 'right' } }).handled, false);
    const { state } = run(onFriday, c, { type: 'open-dial' }, { type: 'dial', input: { type: 'wheel', steps: 1, side: 'left' } });
    assert.equal(state.dial?.value, toMinutes('16:00'));
  });
});

describe('dayStripLegend', () => {
  it('follows the level', () => {
    const c = ctx({ items: friday });
    let state = initDayStrip({ date: '2026-12-04' });
    assert.deepEqual(dayStripLegend(state)[1], [['Shift', '←', '→'], 'semana']);
    state = run(state, c, key('ArrowDown')).state;
    assert.deepEqual(dayStripLegend(state)[0], [['↑', '↓'], 'ordem']);
    state = run(state, c, key('ArrowRight')).state;
    assert.deepEqual(dayStripLegend(state).at(-1), [['Esc'], 'voltar']);
    assert.deepEqual(dayStripLegend(state)[1], [['↑', '↓'], 'hora']);
  });
});
