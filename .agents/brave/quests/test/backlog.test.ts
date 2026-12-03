import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  agoLabel,
  asQuest,
  deletedQueue,
  eligibleItems,
  formatElapsed,
  localDate,
  nextPostpone,
  parkedLabel,
  pickBacklogCards,
  orderMatches,
  priorityRanks,
  rankMatches,
  isHighPriority,
  selectionScore,
  PRIORITY_DEFAULT,
  type BacklogItem,
} from '../src/backlog.ts';
import { durationSeconds, pickVideos, type Video } from '../src/watchLater.ts';
import { neglectMotivation } from '../src/rulesEngine.ts';

function item(id: string, lastTouchedAt: string, extra: Partial<BacklogItem> = {}): BacklogItem {
  return { id, title: id, lastTouchedAt, postponeCount: 0, priority: PRIORITY_DEFAULT, notes: [], ...extra };
}

const TODAY = '2026-11-29';
const NOW = new Date('2026-11-29T12:00:00Z');
// Touched on consecutive days: a is the stalest, f the freshest.
const ITEMS = ['a', 'b', 'c', 'd', 'e', 'f'].map((id, i) => item(id, `2026-10-0${i + 1}T10:00:00.000Z`));
const ids = (items: BacklogItem[]) => items.map((x) => x.id);

describe('eligibleItems', () => {
  it('keeps items never postponed or due today or earlier, hides future ones', () => {
    const items = [
      item('none', '2026-10-01T00:00:00Z'),
      item('past', '2026-10-01T00:00:00Z', { reviewOn: '2026-11-28' }),
      item('today', '2026-10-01T00:00:00Z', { reviewOn: TODAY }),
      item('future', '2026-10-01T00:00:00Z', { reviewOn: '2026-11-30' }),
    ];
    assert.deepEqual(ids(eligibleItems(items, TODAY)), ['none', 'past', 'today']);
  });

  it('a postpone with a time waits for that time', () => {
    const items = [
      item('day', '2026-10-01T00:00:00Z', { reviewOn: TODAY }),
      item('later', '2026-10-01T00:00:00Z', { reviewOn: `${TODAY} 14:30` }),
      item('earlier', '2026-10-01T00:00:00Z', { reviewOn: `${TODAY} 08:00` }),
    ];
    const at = (h: number, m: number) => new Date(`${TODAY}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`);
    assert.deepEqual(ids(eligibleItems(items, TODAY, at(9, 0))), ['day', 'earlier']);
    assert.deepEqual(ids(eligibleItems(items, TODAY, at(14, 30))), ['day', 'later', 'earlier']);
  });
});

describe('pickBacklogCards', () => {
  it('first view of the day shows the longest-parked items first', () => {
    assert.deepEqual(ids(pickBacklogCards(ITEMS, TODAY, 0, NOW, 4)), ['a', 'b', 'c', 'd']);
  });

  it('later views rotate to the next window, wrapping around', () => {
    assert.deepEqual(ids(pickBacklogCards(ITEMS, TODAY, 1, NOW, 4)), ['e', 'f', 'a', 'b']);
    assert.deepEqual(ids(pickBacklogCards(ITEMS, TODAY, 2, NOW, 4)), ['c', 'd', 'e', 'f']);
  });

  it('is deterministic regardless of input order', () => {
    const shuffled = [ITEMS[3]!, ITEMS[0]!, ITEMS[5]!, ITEMS[1]!, ITEMS[4]!, ITEMS[2]!];
    assert.deepEqual(ids(pickBacklogCards(shuffled, TODAY, 0, NOW, 4)), ['a', 'b', 'c', 'd']);
  });

  it('breaks ties in last-touched time by title', () => {
    const tie = [item('z', '2026-10-01T00:00:00Z'), item('m', '2026-10-01T00:00:00Z')];
    assert.deepEqual(ids(pickBacklogCards(tie, TODAY, 0, NOW)), ['m', 'z']);
  });

  it('shows everything, without repeating, when there are fewer items than cards', () => {
    assert.deepEqual(ids(pickBacklogCards(ITEMS.slice(0, 3), TODAY, 5, NOW, 4)), ['a', 'b', 'c']);
  });

  it('skips postponed items, and returns nothing once all are postponed ("pronto por hoje")', () => {
    const postponed = ITEMS.map((x, i) => (i < 2 ? { ...x, reviewOn: '2026-12-02' } : x));
    assert.deepEqual(ids(pickBacklogCards(postponed, TODAY, 0, NOW, 4)), ['c', 'd', 'e', 'f']);
    const all = ITEMS.map((x) => ({ ...x, reviewOn: '2026-12-02' }));
    assert.deepEqual(pickBacklogCards(all, TODAY, 0, NOW), []);
  });
});

describe('pickBacklogCards with priority', () => {
  it('defaults to seven cards', () => {
    const many = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'].map((id) => item(id, '2026-10-01T10:00:00Z'));
    assert.equal(pickBacklogCards(many, TODAY, 0, NOW).length, 7);
  });

  it('lets a high-priority item overtake a slightly staler one, 20 points per day', () => {
    const stale = item('stale', '2026-11-19T12:00:00Z'); // 10 days
    const liked = item('liked', '2026-11-24T12:00:00Z', { priority: 1620 }); // 5 days + 6
    assert.deepEqual(ids(pickBacklogCards([stale, liked], TODAY, 0, NOW)), ['liked', 'stale']);
    assert.equal(selectionScore(liked, NOW), 11);
    assert.equal(selectionScore(stale, NOW), 10);
  });
});

describe('orderMatches', () => {
  it('turns the confirmed order into every pair, top beats bottom', () => {
    assert.deepEqual(orderMatches(['c', 'a', 'b']), [
      { winner: 'c', loser: 'a' },
      { winner: 'c', loser: 'b' },
      { winner: 'a', loser: 'b' },
    ]);
  });

  it('one card is no comparison', () => {
    assert.deepEqual(orderMatches(['a']), []);
  });

  it('N cards make N(N-1)/2 matches', () => {
    assert.equal(orderMatches(['a', 'b', 'c', 'd', 'e']).length, 10);
  });

  it('a box of equals comes out ordered like the box', () => {
    const r = rankMatches(new Map(), orderMatches(['c', 'a', 'b']));
    assert.ok(r.get('c')! > r.get('a')! && r.get('a')! > r.get('b')!);
    // Elo is zero-sum: the box as a whole keeps its points.
    assert.equal([...r.values()].reduce((sum, v) => sum + v, 0), 4500);
  });

  it('an upset moves the ratings more than an expected result', () => {
    const r = rankMatches(new Map([['fav', 1700], ['dog', 1400]]), orderMatches(['dog', 'fav']));
    assert.deepEqual([r.get('dog'), r.get('fav')], [1427, 1673]); // vs ±5 when the favourite wins
  });
});

describe('priorityRanks', () => {
  it('ranks by priority, ties share a place', () => {
    const r = priorityRanks([
      { id: 'a', priority: 1500 },
      { id: 'b', priority: 1600 },
      { id: 'c', priority: 1500 },
      { id: 'd', priority: 1400 },
    ]);
    assert.deepEqual(Object.fromEntries(r), { b: 1, a: 2, c: 2, d: 4 });
  });
});

describe('rankMatches', () => {
  it('moves equal ratings 16 points apart, as Elo with K=32', () => {
    const r = rankMatches(new Map(), [{ winner: 'a', loser: 'b' }]);
    assert.deepEqual([...r], [
      ['a', 1516],
      ['b', 1484],
    ]);
  });

  it('gains little from beating a much weaker card', () => {
    const r = rankMatches(new Map([['a', 1800], ['b', 1400]]), [{ winner: 'a', loser: 'b' }]);
    assert.equal(r.get('a'), 1803);
    assert.equal(r.get('b'), 1397);
  });

  it('chains several matches, only returning who played', () => {
    const r = rankMatches(new Map([['z', 1500]]), [
      { winner: 'a', loser: 'b' },
      { winner: 'a', loser: 'c' },
    ]);
    assert.ok(r.get('a')! > 1530);
    assert.equal(r.has('z'), false);
  });
});

describe('isHighPriority', () => {
  const all = [1700, 1600, 1550, 1500, 1500, 1500, 1500, 1500].map((priority, i) => item(`p${i}`, NOW.toISOString(), { priority }));
  it('is the top quartile, and only above the default', () => {
    assert.deepEqual(all.filter((x) => isHighPriority(x, all)).map((x) => x.priority), [1700, 1600]);
    const flat = all.map((x) => ({ ...x, priority: PRIORITY_DEFAULT }));
    assert.equal(flat.some((x) => isHighPriority(x, flat)), false);
  });
});

describe('nextPostpone', () => {
  it('uses the shorter 2, 4, 14 ladder for high-priority items', () => {
    assert.equal(nextPostpone({ postponeCount: 0 }, TODAY, true).reviewOn, '2026-12-01');
    assert.equal(nextPostpone({ postponeCount: 1 }, TODAY, true).reviewOn, '2026-12-03');
    assert.equal(nextPostpone({ postponeCount: 5 }, TODAY, true).reviewOn, '2026-12-13');
  });

  it('grows 3, 7, then 30 days and stays at 30', () => {
    assert.deepEqual(nextPostpone({ postponeCount: 0 }, TODAY), { reviewOn: '2026-12-02', postponeCount: 1 });
    assert.deepEqual(nextPostpone({ postponeCount: 1 }, TODAY), { reviewOn: '2026-12-06', postponeCount: 2 });
    assert.deepEqual(nextPostpone({ postponeCount: 2 }, TODAY), { reviewOn: '2026-12-29', postponeCount: 3 });
    assert.deepEqual(nextPostpone({ postponeCount: 7 }, TODAY), { reviewOn: '2026-12-29', postponeCount: 8 });
  });

  it('crosses month and year boundaries', () => {
    assert.equal(nextPostpone({ postponeCount: 2 }, '2026-12-15').reviewOn, '2027-01-14');
    assert.equal(nextPostpone({ postponeCount: 0 }, '2027-02-27').reviewOn, '2027-03-02');
  });
});

describe('parkedLabel', () => {
  const now = new Date(2026, 10, 29, 9, 0);
  const daysAgo = (days: number) => new Date(2026, 10, 29 - days, 20, 0).toISOString();

  it('counts whole calendar days', () => {
    assert.equal(parkedLabel(new Date(2026, 10, 29, 1, 0).toISOString(), now), 'mexido hoje');
    assert.equal(parkedLabel(daysAgo(1), now), 'parado desde ontem');
    assert.equal(parkedLabel(daysAgo(5), now), 'parado há 5 dias');
    assert.equal(parkedLabel(daysAgo(21), now), 'parado há 3 semanas');
    assert.equal(parkedLabel(daysAgo(95), now), 'parado há 3 meses');
    assert.equal(parkedLabel(daysAgo(800), now), 'parado há 2 anos');
  });
});

describe('formatElapsed', () => {
  it('uses m:ss under an hour and h:mm:ss after', () => {
    assert.equal(formatElapsed(0), '0:00');
    assert.equal(formatElapsed(65_000), '1:05');
    assert.equal(formatElapsed(3_725_000), '1:02:05');
    assert.equal(formatElapsed(-5), '0:00');
  });
});

describe('asQuest', () => {
  it('lets neglectMotivation judge a parked item by its last touch', () => {
    const now = new Date('2026-11-29T12:00:00Z');
    const stale = item('x', '2026-11-01T12:00:00Z', { motivation: 'porque sim' });
    const fresh = item('y', '2026-11-28T12:00:00Z', { motivation: 'porque sim' });
    assert.equal(neglectMotivation(asQuest(stale), now), 'porque sim');
    assert.equal(neglectMotivation(asQuest(fresh), now), undefined);
    assert.equal(neglectMotivation(asQuest(item('z', '2026-11-01T12:00:00Z')), now), undefined);
  });
});

describe('localDate', () => {
  it('formats the local calendar date', () => {
    assert.equal(localDate(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
  });
});

describe('pickVideos', () => {
  const at = (id: string, duration: string): Video => ({ id, title: id, channel: 'c', duration, thumbnail: '', url: '' });
  // 4 short, 4 medium, 4 long, plus 2 without a length.
  const videos: Video[] = [
    ...['3:10', '9:59', '10:00', '0:45'].map((d, i) => at(`s${i}`, d)),
    ...['10:01', '14:00', '25:00', '18:30'].map((d, i) => at(`m${i}`, d)),
    ...['25:01', '1:02:03', '40:00', '3:00:00'].map((d, i) => at(`l${i}`, d)),
    at('live', ''),
    at('gone', 'AO VIVO'),
  ];
  const vid = (list: Video[]) => list.map((v) => v.id);
  const bucket = (id: string) => id[0];

  it('reads YouTube lengths, and nothing else', () => {
    assert.equal(durationSeconds('9:59'), 599);
    assert.equal(durationSeconds('1:02:03'), 3723);
    assert.equal(durationSeconds(''), undefined);
    assert.equal(durationSeconds('AO VIVO'), undefined);
  });

  it('shows 2 short, 2 medium, 2 long, shortest first, never one without length', () => {
    for (const turn of [0, 1, 2, 5]) {
      const picked = pickVideos(videos, TODAY, turn);
      assert.deepEqual(picked.map((v) => bucket(v.id)), ['s', 's', 'm', 'm', 'l', 'l']);
      const seconds = picked.map((v) => durationSeconds(v.duration)!);
      assert.deepEqual(seconds, [...seconds].sort((a, b) => a - b));
    }
  });

  it('10:00 is short and 25:00 is medium (bounds inclusive)', () => {
    const picked = vid(pickVideos([at('a', '10:00'), at('b', '25:00'), at('c', '25:01')], TODAY, 0));
    assert.deepEqual(picked, ['a', 'b', 'c']);
  });

  it('is stable for the same day and turn, and changes with the day', () => {
    assert.deepEqual(vid(pickVideos(videos, TODAY, 0)), vid(pickVideos([...videos].reverse(), TODAY, 0)));
    const days = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03'].map((day) => vid(pickVideos(videos, day, 0)).join());
    assert.ok(days.some((day) => day !== vid(pickVideos(videos, TODAY, 0)).join()));
  });

  it('rotates through each bucket across turns', () => {
    const seen = new Set([0, 1].flatMap((turn) => vid(pickVideos(videos, TODAY, turn))));
    assert.equal(seen.size, 12);
  });

  it('a short bucket borrows from its neighbours, nearest first', () => {
    const noLong = videos.filter((v) => bucket(v.id) !== 'l');
    assert.deepEqual(pickVideos(noLong, TODAY, 0).map((v) => bucket(v.id)), ['s', 's', 'm', 'm', 'm', 'm']);
    const onlyShort = videos.filter((v) => bucket(v.id) === 's');
    assert.equal(pickVideos(onlyShort, TODAY, 0).length, 4);
  });
});

describe('deleted groups', () => {
  const deleted = (id: string, since: string) => item(id, '2026-10-01T00:00:00Z', { deleted: { tabs: 2, since } });
  it('never become cards, and wait apart, oldest deletion first', () => {
    const items = [item('plain', '2026-10-01T00:00:00Z'), deleted('late', '2026-11-29T10:00:00.000Z'), deleted('early', '2026-11-28T10:00:00.000Z')];
    assert.deepEqual(ids(eligibleItems(items, TODAY)), ['plain']);
    assert.deepEqual(ids(deletedQueue(items)), ['early', 'late']);
  });
  it('say how long ago they went', () => {
    const now = new Date('2026-11-29T12:00:00Z');
    assert.deepEqual(
      ['2026-11-29T11:59:30Z', '2026-11-29T11:55:00Z', '2026-11-29T09:00:00Z', '2026-11-28T11:00:00Z', '2026-11-20T12:00:00Z'].map((iso) => agoLabel(iso, now)),
      ['agora', 'há 5 min', 'há 3 h', 'há 1 dia', 'há 9 dias']
    );
  });
});
