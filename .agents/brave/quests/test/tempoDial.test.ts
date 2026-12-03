import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  accelStep, angleDelta, angleOf, blockArcs, committedOffset, dialLegend, dialTime, hourAngle, initDial,
  isAfternoon, laps, minuteAngle, reduceDial, relativeLabel, stepTo, sweep, type DialInput, type DialState,
} from '../src/components/tempo/dial.ts';

const run = (state: DialState, ...inputs: DialInput[]) => inputs.reduce((s, input) => reduceDial(s, input).state, state);
const key = (k: string, extra: { shift?: boolean; repeat?: boolean } = {}): DialInput => ({ type: 'key', key: k, ...extra });
const right = key('ArrowRight');
const left = key('ArrowLeft');

describe('dial helpers', () => {
  it('stepTo lands on multiples of the step', () => {
    assert.equal(stepTo(787, 5, 1), 790); // 13:07 → 13:10
    assert.equal(stepTo(787, 5, -1), 785);
    assert.equal(stepTo(790, 5, 1), 795);
    assert.equal(stepTo(790, 5, -1), 785);
    assert.equal(stepTo(790, 15, 1), 795);
    assert.equal(stepTo(790, 30, -1), 780);
    assert.equal(stepTo(0, 5, -1), -5);
  });

  it('accelStep goes 5 → 15 → 30 while the key is held', () => {
    assert.equal(accelStep(0), 5);
    assert.equal(accelStep(9), 5);
    assert.equal(accelStep(10), 15);
    assert.equal(accelStep(24), 15);
    assert.equal(accelStep(25), 30);
    assert.equal(accelStep(500), 30);
  });

  it('angleOf: 0 at 12 o’clock, clockwise, screen y down', () => {
    assert.equal(angleOf(0, -10), 0);
    assert.equal(angleOf(10, 0), 90);
    assert.equal(angleOf(0, 10), 180);
    assert.equal(angleOf(-10, 0), 270);
    assert.ok(Math.abs(angleOf(10, -10) - 45) < 1e-9);
  });

  it('angleDelta takes the short way round', () => {
    assert.equal(angleDelta(350, 10), 20);
    assert.equal(angleDelta(10, 350), -20);
    assert.equal(angleDelta(0, 180), 180);
    assert.equal(angleDelta(90, 90), 0);
  });
});

describe('dial: relative (adiar)', () => {
  const start = () => initDial({ mode: 'relative', from: '12:30' });

  it('starts at +0 with Enter meaning +30 min', () => {
    const state = start();
    assert.equal(state.offset, 0);
    assert.equal(committedOffset(state), 30);
    assert.equal(dialTime(state), '13:00');
    assert.deepEqual(relativeLabel(state), { offset: '+30 min', time: '→ 13:00' });
    const result = reduceDial(state, key('Enter'));
    assert.equal(result.done, 'commit');
  });

  it('→ adds 5 min, ← takes it back, never below 0', () => {
    let state = run(start(), right, right, right);
    assert.equal(state.offset, 15);
    assert.equal(dialTime(state), '12:45');
    state = run(state, left, left, left, left, left);
    assert.equal(state.offset, 0);
  });

  it('the design example: +45 min → 13:15', () => {
    const state = run(start(), ...Array<DialInput>(9).fill(right));
    assert.deepEqual(relativeLabel(state), { offset: '+45 min', time: '→ 13:15' });
    assert.equal(minuteAngle(state), 270);
    assert.equal(sweep(state), 270);
  });

  it('each lap of the ring is +1 h', () => {
    const state = run(start(), ...Array<DialInput>(15).fill(right)); // 75 min
    assert.equal(laps(state), 1);
    assert.equal(minuteAngle(state), 90);
    assert.equal(sweep(state), 90);
    assert.deepEqual(relativeLabel(state), { offset: '+1 h 15 min', time: '→ 13:45' });
  });

  it('on an exact hour the sweep is a full ring', () => {
    const state = run(start(), ...Array<DialInput>(12).fill(right));
    assert.equal(state.offset, 60);
    assert.equal(sweep(state), 360);
    assert.equal(minuteAngle(state), 0);
  });

  it('Shift+→ is 1 min', () => {
    assert.equal(run(start(), key('ArrowRight', { shift: true }), key('ArrowRight', { shift: true })).offset, 2);
  });

  it('holding → accelerates: 10 steps of 5, then 15, then 30, snapped', () => {
    let state = run(start(), right);
    for (let i = 0; i < 9; i++) state = run(state, key('ArrowRight', { repeat: true }));
    assert.equal(state.offset, 50);
    state = run(state, key('ArrowRight', { repeat: true })); // 10th repeat: step 15
    assert.equal(state.offset, 60);
    for (let i = 0; i < 14; i++) state = run(state, key('ArrowRight', { repeat: true }));
    assert.equal(state.offset, 270);
    state = run(state, key('ArrowRight', { repeat: true })); // 25th: step 30
    assert.equal(state.offset, 300);
    // Releasing and pressing again starts slow.
    state = run(state, right);
    assert.equal(state.offset, 305);
  });

  it('stops at the end of the day (or maxOffset)', () => {
    const late = initDial({ mode: 'relative', from: '23:30' });
    assert.equal(late.maxOffset, 29);
    assert.equal(run(late, ...Array<DialInput>(20).fill(right)).offset, 29);
    assert.equal(committedOffset(late), 29);
    const capped = initDial({ mode: 'relative', from: '10:00', maxOffset: 20 });
    assert.equal(run(capped, right, right, right, right, right).offset, 20);
  });

  it('wheel: 5 min per notch, 1 with fine; up is forward', () => {
    assert.equal(run(start(), { type: 'wheel', steps: 3 }).offset, 15);
    assert.equal(run(start(), { type: 'wheel', steps: 2, fine: true }).offset, 2);
    assert.equal(run(start(), { type: 'wheel', steps: 2 }, { type: 'wheel', steps: -1 }).offset, 5);
  });

  it('↑↓ and Tab are not the relative dial’s keys', () => {
    for (const k of ['ArrowUp', 'ArrowDown', 'Tab', 'x']) assert.equal(reduceDial(start(), key(k)).handled, false, k);
  });

  it('Esc cancels', () => {
    assert.equal(reduceDial(start(), key('Escape')).done, 'cancel');
  });

  it('drag: the hand jumps to the pointer in this lap and keeps counting laps', () => {
    let state = run(start(), { type: 'drag-start', angle: 90 });
    assert.equal(state.offset, 15);
    state = run(state, { type: 'drag-move', angle: 180 }, { type: 'drag-move', angle: 270 }, { type: 'drag-move', angle: 0 });
    assert.equal(state.offset, 60);
    state = run(state, { type: 'drag-move', angle: 90 });
    assert.equal(state.offset, 75);
    state = run(state, { type: 'drag-end' });
    assert.equal(state.drag, undefined);
    assert.equal(state.offset, 75);
  });

  it('drag snaps to 5 min, or 1 min when fine', () => {
    let state = run(start(), { type: 'drag-start', angle: 0 }, { type: 'drag-move', angle: 40 });
    assert.equal(state.offset, 5); // 6.67 min → 5
    state = run(state, { type: 'drag-move', angle: 40, fine: true });
    assert.equal(state.offset, 7);
  });

  it('dragging back past 0 stops at 0 and picks up at once going forward', () => {
    let state = run(start(), { type: 'drag-start', angle: 0 });
    state = run(state, { type: 'drag-move', angle: 300 }, { type: 'drag-move', angle: 240 });
    assert.equal(state.offset, 0);
    state = run(state, { type: 'drag-move', angle: 270 });
    assert.equal(state.offset, 0);
    state = run(state, { type: 'drag-move', angle: 300 });
    assert.equal(state.offset, 5);
  });

  it('arcs: blocks inside the current lap’s hour, from the base', () => {
    const state = run(start(), right, right, right, right); // +20 → 12:50, lap 0: 12:30..13:30
    const arcs = blockArcs(state, [
      { start: '12:45', end: '13:00', label: 'Almoço', tone: 'routine' },
      { start: '13:15', end: '14:00', label: 'Aula' },
      { start: '15:00', end: '16:00', label: 'Fora' },
    ]);
    assert.equal(arcs.length, 2);
    assert.deepEqual([arcs[0]!.startAngle, arcs[0]!.endAngle, arcs[0]!.hit], [90, 180, true]);
    assert.deepEqual([arcs[1]!.startAngle, arcs[1]!.endAngle, arcs[1]!.hit], [270, 360, false]);
    assert.equal(arcs[1]!.tone, 'routine');
  });

  it('arcs follow the lap', () => {
    const state = run(start(), ...Array<DialInput>(13).fill(right)); // +65 → lap 1: 13:30..14:30
    const arcs = blockArcs(state, [{ start: '12:45', end: '13:00' }, { start: '14:00', end: '15:00', tone: 'mission' }]);
    assert.deepEqual(arcs.map((a) => [a.startAngle, a.endAngle, a.tone]), [[180, 360, 'mission']]);
  });

  it('legend says what Enter does now', () => {
    assert.deepEqual(dialLegend(start()).at(2), [['Enter'], '+30 min']);
    assert.deepEqual(dialLegend(run(start(), right)).at(2), [['Enter'], 'adiar']);
  });
});

describe('dial: absolute (hora)', () => {
  const start = (time = '14:00') => initDial({ mode: 'absolute', time });
  /** The minute selected (→ from the hour the dial opens on). */
  const min = (time = '14:00') => run(start(time), right);

  it('starts with the hour highlighted, reading the time; → goes to the minute', () => {
    const state = start('14:30');
    assert.equal(state.focus, 'hour');
    assert.equal(run(state, right).focus, 'minute');
    assert.equal(dialTime(state), '14:30');
    assert.equal(isAfternoon(state), true);
    assert.equal(minuteAngle(state), 180);
    assert.equal(hourAngle(state), 75); // 2:30 on a 12 h face
  });

  it('hour hand moves with the minutes like a real clock', () => {
    assert.equal(hourAngle(start('00:00')), 0);
    assert.equal(hourAngle(start('03:00')), 90);
    assert.equal(hourAngle(start('15:00')), 90);
    assert.equal(hourAngle(start('09:45')), 292.5);
  });

  const up = key('ArrowUp');
  const down = key('ArrowDown');

  it('↑/↓ on the minute: ±5, carrying into the hour', () => {
    assert.equal(dialTime(run(min('14:55'), up)), '15:00');
    assert.equal(dialTime(run(min('14:00'), down)), '13:55');
    assert.equal(dialTime(run(min('14:07'), up)), '14:10');
    assert.equal(dialTime(run(min('14:07'), key('ArrowUp', { shift: true }))), '14:08');
  });

  it('←/→ select the hour and the minute and turn nothing', () => {
    let state = run(start('14:20'), left);
    assert.equal(state.focus, 'hour');
    assert.equal(dialTime(state), '14:20');
    assert.equal(state.touched, false);
    state = run(state, left);
    assert.equal(state.focus, 'hour');
    state = run(state, right);
    assert.equal(state.focus, 'minute');
    assert.equal(dialTime(state), '14:20');
  });

  it('↑/↓ on the hour is ±1 h and keeps the minutes', () => {
    let state = run(start('14:20'), left, up, up);
    assert.equal(dialTime(state), '16:20');
    state = run(state, down);
    assert.equal(dialTime(state), '15:20');
    assert.equal(state.focus, 'hour');
  });

  it('Tab swaps manhã and tarde', () => {
    let state = run(start('09:15'), key('Tab'));
    assert.equal(dialTime(state), '21:15');
    state = run(state, key('Tab'));
    assert.equal(dialTime(state), '09:15');
    assert.equal(isAfternoon(state), false);
  });

  it('wraps around midnight both ways', () => {
    assert.equal(dialTime(run(min('23:55'), up)), '00:00');
    assert.equal(dialTime(run(min('00:00'), down)), '23:55');
    assert.equal(dialTime(run(start('23:10'), up)), '00:10');
  });

  it('digits set the minute: 05, 45, and a first digit of 6+ finishes it', () => {
    assert.equal(dialTime(run(min('14:10'), key('0'), key('5'))), '14:05');
    let state = run(min('14:10'), key('4'));
    assert.equal(dialTime(state), '14:04');
    assert.equal(state.typed, '4');
    state = run(state, key('5'));
    assert.equal(dialTime(state), '14:45');
    assert.equal(state.typed, '');
    state = run(min('14:10'), key('7'));
    assert.equal(dialTime(state), '14:07');
    assert.equal(state.typed, '');
    // A second digit that would pass 59 starts over.
    assert.equal(dialTime(run(min('14:10'), key('5'), key('9'))), '14:59');
    assert.equal(dialTime(run(min('14:10'), key('6'), key('2'))), '14:02');
  });

  it('digits set the hour: one digit keeps the half of the day, 13..23 are exact', () => {
    let state = run(start('14:30'), left, key('9'));
    assert.equal(dialTime(state), '21:30'); // 9 in the afternoon
    assert.equal(state.focus, 'minute'); // a first digit of 3+ finishes the hour
    state = run(start('08:30'), left, key('1'));
    assert.equal(dialTime(state), '01:30');
    assert.equal(state.focus, 'hour');
    state = run(state, key('4'));
    assert.equal(dialTime(state), '14:30');
    assert.equal(state.focus, 'minute');
    assert.equal(dialTime(run(start('08:30'), left, key('0'), key('9'))), '09:30');
    assert.equal(dialTime(run(start('08:30'), left, key('1'), key('2'))), '00:30'); // 12 on the face, morning
    assert.equal(dialTime(run(start('15:30'), left, key('1'), key('2'))), '12:30');
    assert.equal(dialTime(run(start('08:30'), left, key('2'), key('5'))), '05:30'); // 25 starts over as 5
  });

  it('hour then minute by typing only: 1 4 3 0', () => {
    assert.equal(dialTime(run(start('08:00'), left, key('1'), key('4'), key('3'), key('0'))), '14:30');
  });

  it('moving the selection or turning drops half-typed digits', () => {
    const state = run(min('14:10'), key('4'), left, key('1'));
    assert.equal(dialTime(state), '13:04');
    assert.equal(run(min('14:10'), key('4'), up).typed, '');
    assert.equal(run(min('14:10'), key('4'), { type: 'wheel', steps: 1 }).typed, '');
  });

  it('digits are not the relative dial’s keys', () => {
    assert.equal(reduceDial(initDial({ mode: 'relative', from: '12:00' }), key('3')).handled, false);
  });

  it('clicking the readout selects the hand', () => {
    const state = run(start('14:10'), { type: 'select', hand: 'hour' });
    assert.equal(state.focus, 'hour');
    assert.equal(dialTime(state), '14:10');
    assert.equal(reduceDial(initDial({ mode: 'relative', from: '12:00' }), { type: 'select', hand: 'hour' }).handled, false);
  });

  it('clicking a number on the face sets the selected hand to it', () => {
    assert.equal(dialTime(run(start('14:10'), { type: 'pick', number: 3 })), '15:10'); // the hour is selected
    assert.equal(dialTime(run(min('14:10'), { type: 'pick', number: 3 })), '14:15');
    assert.equal(dialTime(run(min('14:10'), { type: 'pick', number: 12 })), '14:00');
    const hour = run(start('14:10'), { type: 'select', hand: 'hour' });
    assert.equal(dialTime(run(hour, { type: 'pick', number: 9 })), '21:10');
    assert.equal(dialTime(run(hour, { type: 'pick', number: 12 })), '12:10');
    assert.equal(dialTime(run(start('08:10'), { type: 'select', hand: 'hour' }, { type: 'pick', number: 12 })), '00:10');
    assert.equal(reduceDial(start('14:10'), { type: 'pick', number: 13 }).handled, false);
  });

  it('wheel: left half turns the hour, right half the minute, and moves the highlight', () => {
    let state = run(start('14:00'), { type: 'wheel', steps: 2, side: 'left' });
    assert.equal(dialTime(state), '16:00');
    assert.equal(state.focus, 'hour');
    state = run(state, { type: 'wheel', steps: 1, side: 'right' });
    assert.equal(dialTime(state), '16:05');
    assert.equal(state.focus, 'minute');
    state = run(state, { type: 'wheel', steps: -3, side: 'right', fine: true });
    assert.equal(dialTime(state), '16:02');
  });

  it('holding ↑ accelerates the minute', () => {
    let state = run(min('08:00'), up);
    for (let i = 0; i < 12; i++) state = run(state, key('ArrowUp', { repeat: true }));
    // 10 steps of 5 (08:50), then 3 of 15 (09:05 → 09:15 → 09:30, snapped to 15).
    assert.equal(dialTime(state), '09:30');
  });

  it('drag on the outer ring sets the minute in this hour and carries past 12', () => {
    let state = run(start('14:10'), { type: 'drag-start', angle: 270, radius: 0.9 });
    assert.equal(dialTime(state), '14:45');
    assert.equal(state.focus, 'minute');
    state = run(state, { type: 'drag-move', angle: 330 }, { type: 'drag-move', angle: 30 });
    assert.equal(dialTime(state), '15:05');
    state = run(state, { type: 'drag-move', angle: 300 });
    assert.equal(dialTime(state), '14:50');
  });

  it('drag inside turns the hour in whole hours, in this half of the day', () => {
    let state = run(start('14:10'), { type: 'drag-start', angle: 120, radius: 0.3 });
    assert.equal(state.focus, 'hour');
    assert.equal(dialTime(state), '16:10');
    state = run(state, { type: 'drag-move', angle: 150 }, { type: 'drag-move', angle: 185 });
    assert.equal(dialTime(state), '18:10');
    state = run(state, { type: 'drag-end' });
    assert.equal(state.drag, undefined);
  });

  it('drag-move without drag-start is ignored', () => {
    assert.equal(reduceDial(start(), { type: 'drag-move', angle: 90 }).handled, false);
  });

  it('arcs show the half of the day on the face, clipped to it', () => {
    const morning = blockArcs(start('09:00'), [
      { start: '06:00', end: '09:30', label: 'Manhã', tone: 'routine' },
      { start: '11:00', end: '13:00', label: 'Almoço' },
      { start: '14:30', end: '15:00', label: 'Dentista', tone: 'mission' },
    ]);
    assert.deepEqual(morning.map((a) => [a.label, a.startAngle, a.endAngle, a.hit]), [
      ['Manhã', 180, 285, true],
      ['Almoço', 330, 360, false],
    ]);
    const afternoon = blockArcs(start('14:35'), [{ start: '11:00', end: '13:00' }, { start: '14:30', label: 'Dentista', tone: 'mission' }]);
    // 12:00..13:00 of Almoço, and Dentista as a 10 min mark that the time falls on.
    assert.deepEqual(afternoon.map((a) => [a.startAngle, a.endAngle, a.hit]), [[0, 30, false], [75, 80, true]]);
  });

  it('a block that runs past midnight ends at the end of the day', () => {
    const arcs = blockArcs(start('23:00'), [{ start: '22:00', end: '01:00' }]);
    assert.deepEqual(arcs.map((a) => [a.startAngle, a.endAngle, a.hit]), [[300, 360, true]]);
  });

  it('legend names the highlighted hand', () => {
    assert.deepEqual(dialLegend(min()).at(1), [['↑', '↓'], 'minuto']);
    assert.deepEqual(dialLegend(start()).at(1), [['↑', '↓'], 'hora']);
    assert.deepEqual(dialLegend(start()).at(2), [['0-9'], 'digitar']);
    assert.deepEqual(dialLegend(start(), 'voltar').at(-1), [['Esc'], 'voltar']);
  });
});
