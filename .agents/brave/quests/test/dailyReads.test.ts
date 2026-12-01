import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DAILY_SOURCES, MAX_FIXED, pickDailyReads, toggleFixed, withFeeds } from '../src/dailyReads.ts';
import { makeRoomForFollowed, MAX_VIDEOS, type Video } from '../src/watchLater.ts';
import type { Config, DailyRead } from '../src/flowBrave.ts';

const read = (source: string, fixed: boolean): DailyRead => ({ source, kind: source, label: source, title: source, summary: '', fixed });
const ids = (reads: readonly { source: string }[]) => reads.map((r) => r.source);
const config = (dailyFixed: string[], feeds: Config['feeds'] = []): Config => ({ sections: [], favoritesOnTop: 10, city: null, legacyApps: [], channels: [], feeds, dailyFixed, weekGrid: false, firstDay: null });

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

  it('caps the fixed ones at 9', () => {
    const many = Array.from({ length: 11 }, (_, i) => read(`f${i}`, true));
    assert.equal(pickDailyReads(many, 0).length, MAX_FIXED);
  });
});

describe('toggleFixed', () => {
  it('flips a source and refuses a tenth fixed one', () => {
    assert.deepEqual(toggleFixed(config(['wikipedia']), 'hn')?.dailyFixed, ['wikipedia', 'hn']);
    assert.deepEqual(toggleFixed(config(['wikipedia', 'hn']), 'wikipedia')?.dailyFixed, ['hn']);
    const full = config(DAILY_SOURCES.map((s) => s.id));
    assert.equal(toggleFixed({ ...full, feeds: [{ name: 'F', url: 'https://f' }] }, 'https://f'), undefined);
    assert.deepEqual(toggleFixed(full, 'hn')?.dailyFixed.length, MAX_FIXED - 1);
  });
});

describe('withFeeds', () => {
  const a = { name: 'A', url: 'https://a' };
  const b = { name: 'B', url: 'https://b' };
  it('keeps the switch of an edited feed and drops a removed one', () => {
    assert.deepEqual(withFeeds(config(['hn', 'https://a'], [a, b]), [{ name: 'A', url: 'https://a2' }, b]).dailyFixed, ['hn', 'https://a2']);
    assert.deepEqual(withFeeds(config(['hn', 'https://a'], [a, b]), [b]).dailyFixed, ['hn']);
  });
  it('reordering or adding does not move the switch', () => {
    assert.deepEqual(withFeeds(config(['https://a'], [a, b]), [b, a]).dailyFixed, ['https://a']);
    assert.deepEqual(withFeeds(config(['https://a'], [a]), [a, b]).dailyFixed, ['https://a']);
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
