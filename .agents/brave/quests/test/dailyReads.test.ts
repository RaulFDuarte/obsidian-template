import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { clampRotation, cycleState, DAILY_SOURCES, MAX_FIXED, missingDefaults, pickDailyReads, removeEntry, restoreDefaults, saveFeed } from '../src/dailyReads.ts';
import { makeRoomForFollowed, MAX_VIDEOS, type Video } from '../src/watchLater.ts';
import type { Config, DailyEntry, DailyRead } from '../src/flowBrave.ts';

const read = (source: string, fixed: boolean): DailyRead => ({ source, kind: source, label: source, title: source, summary: '', fixed });
const ids = (reads: readonly { source: string }[]) => reads.map((r) => r.source);
const config = (daily: DailyEntry[], dailyRotation = 1): Config => ({ sections: [], favoritesOnTop: 10, city: null, legacyApps: [], channels: [], daily, dailyRotation, weekGrid: false, firstDay: null, theme: { preset: 'quests' } });
const countOf = (c: Config, state: DailyEntry['state']) => c.daily.filter((entry) => entry.state === state).length;

describe('pickDailyReads', () => {
  const reads = [read('wikipedia', true), read('leetcode', true), read('apod', false), read('hn', false), read('quanta', false)];

  it('shows every fixed read and one rotating read, chosen by the tab draw', () => {
    assert.deepEqual(ids(pickDailyReads(reads, 0)), ['wikipedia', 'leetcode', 'apod']);
    assert.deepEqual(ids(pickDailyReads(reads, 0.5)), ['wikipedia', 'leetcode', 'hn']);
    assert.deepEqual(ids(pickDailyReads(reads, 0.999)), ['wikipedia', 'leetcode', 'quanta']);
  });

  it('every rotating read comes up for some draw', () => {
    const seen = new Set(Array.from({ length: 30 }, (_, i) => pickDailyReads(reads, i / 30).at(-1)!.source));
    assert.deepEqual([...seen].sort(), ['apod', 'hn', 'quanta']);
  });

  it('without rotating reads, only the fixed ones; without fixed ones, just the rotating one', () => {
    assert.deepEqual(ids(pickDailyReads(reads.slice(0, 2), 0.7)), ['wikipedia', 'leetcode']);
    assert.deepEqual(ids(pickDailyReads(reads.slice(2), 0.7)), ['quanta']);
    assert.deepEqual(pickDailyReads([], 0.7), []);
  });

  it('shows as many rotating reads as asked, consecutive from the draw, wrapping around, never repeating', () => {
    assert.deepEqual(ids(pickDailyReads(reads, 0, 2)), ['wikipedia', 'leetcode', 'apod', 'hn']);
    assert.deepEqual(ids(pickDailyReads(reads, 0.999, 2)), ['wikipedia', 'leetcode', 'quanta', 'apod']);
    assert.deepEqual(ids(pickDailyReads(reads, 0.5, 9)), ['wikipedia', 'leetcode', 'hn', 'quanta', 'apod']);
  });

  it('caps the fixed ones at 9', () => {
    const many = Array.from({ length: 11 }, (_, i) => read(`f${i}`, true));
    assert.equal(pickDailyReads(many, 0).length, MAX_FIXED);
  });
});

describe('cycleState', () => {
  it('goes off, fixed, rotating, off again', () => {
    const start = config([{ id: 'hn', state: 'off' }]);
    const fixed = cycleState(start, 'hn')!;
    assert.equal(fixed.config.daily[0]!.state, 'fixed');
    const rotating = cycleState(fixed.config, 'hn')!;
    assert.equal(rotating.config.daily[0]!.state, 'rotating');
    assert.equal(cycleState(rotating.config, 'hn')!.config.daily[0]!.state, 'off');
  });

  it('skips fixed when 9 are fixed already, and says so', () => {
    const full = config([...DAILY_SOURCES.map((s) => ({ id: s.id, state: 'fixed' as const })), { id: 'https://f', name: 'F', url: 'https://f', state: 'off' as const }]);
    const result = cycleState(full, 'https://f')!;
    assert.equal(result.skippedFixed, true);
    assert.equal(result.config.daily.at(-1)!.state, 'rotating');
    assert.equal(countOf(result.config, 'fixed'), MAX_FIXED);
  });

  it('is undefined for a source that is not in the list', () => {
    assert.equal(cycleState(config([]), 'hn'), undefined);
  });
});

describe('removeEntry and restoreDefaults', () => {
  const all = config(DAILY_SOURCES.map((s) => ({ id: s.id, state: s.id === 'wikipedia' ? ('fixed' as const) : ('rotating' as const) })));

  it('a deleted built-in source leaves the list and can be restored', () => {
    const without = removeEntry(removeEntry(all, 'hn'), 'wikipedia');
    assert.equal(without.daily.length, DAILY_SOURCES.length - 2);
    assert.deepEqual(missingDefaults(without).map((s) => s.id), ['wikipedia', 'hn']);
    const { config: back, restored } = restoreDefaults(without);
    assert.equal(restored, 2);
    // at the end, in the default state (wikipedia is one of the deck's two fixed ones)
    assert.deepEqual(back.daily.slice(-2), [{ id: 'wikipedia', state: 'fixed' }, { id: 'hn', state: 'rotating' }]);
  });

  it('restoring keeps what is in the list as it was, and does nothing when nothing is missing', () => {
    assert.deepEqual(restoreDefaults(all), { config: all, restored: 0 });
    const feed = { id: 'https://f', name: 'F', url: 'https://f', state: 'off' as const };
    const mixed = config([feed, { id: 'quanta', state: 'off' }]);
    const { config: back } = restoreDefaults(mixed);
    assert.deepEqual(back.daily.slice(0, 2), [feed, { id: 'quanta', state: 'off' }]);
    assert.equal(back.daily.length, DAILY_SOURCES.length + 1);
  });

  it('never restores past 9 fixed', () => {
    const nine = config(Array.from({ length: 9 }, (_, i) => ({ id: `https://f${i}`, name: 'F', url: `https://f${i}`, state: 'fixed' as const })));
    const { config: back } = restoreDefaults(nine);
    assert.equal(countOf(back, 'fixed'), 9);
  });
});

describe('saveFeed', () => {
  const a: DailyEntry = { id: 'https://a', name: 'A', url: 'https://a', state: 'fixed' };
  const b: DailyEntry = { id: 'https://b', name: 'B', url: 'https://b', state: 'rotating' };
  it('a new feed joins rotating, at the end', () => {
    assert.deepEqual(saveFeed(config([a]), { name: 'B', url: 'https://b' }).daily, [a, b]);
  });
  it('editing keeps the state and the place, even when the address changes', () => {
    assert.deepEqual(saveFeed(config([a, b]), { name: 'A2', url: 'https://a2' }, 'https://a').daily, [{ id: 'https://a2', name: 'A2', url: 'https://a2', state: 'fixed' }, b]);
  });
  it('an address already in the list is not repeated', () => {
    assert.equal(saveFeed(config([a, b]), { name: 'B', url: 'https://b' }).daily.length, 2);
    assert.equal(saveFeed(config([a, b]), { name: 'A', url: 'https://b' }, 'https://a').daily.length, 1);
  });
});

describe('clampRotation', () => {
  it('stays between 1 and 5', () => {
    assert.deepEqual([0, 1, 3, 5, 6].map(clampRotation), [1, 1, 3, 5, 5]);
  });
});

describe('makeRoomForFollowed', () => {
  const v = (id: string): Video => ({ id, title: id, channel: 'c', duration: '1:00', thumbnail: '', url: '' });
  const picked = ['s1', 's2', 'm1', 'm2', 'l1', 'l2'].map(v);
  it('each followed video takes the place of the first common one, so the column stays at 6', () => {
    assert.deepEqual(makeRoomForFollowed(picked, 0).map((x) => x.id), ['s1', 's2', 'm1', 'm2', 'l1', 'l2']);
    assert.deepEqual(makeRoomForFollowed(picked, 1).map((x) => x.id), ['s2', 'm1', 'm2', 'l1', 'l2']);
    assert.deepEqual(makeRoomForFollowed(picked, 2).map((x) => x.id), ['m1', 'm2', 'l1', 'l2']);
    assert.deepEqual(makeRoomForFollowed(picked, 7), []);
    for (let followed = 0; followed <= 8; followed++) assert.ok(Math.min(followed, MAX_VIDEOS) + makeRoomForFollowed(picked, followed).length <= MAX_VIDEOS);
  });
});
