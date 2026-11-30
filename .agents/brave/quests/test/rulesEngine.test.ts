import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { selectQuestsForBlock, minutesLate, neglectMotivation, isBlockActiveNow } from '../src/rulesEngine.ts';
import type { Quest } from '../src/types.ts';

function makeQuest(id: string, urgencyRank: number, status: Quest['status'] = 'pending'): Quest {
  return { id, title: id, type: 'side', status, urgencyRank };
}

describe('selectQuestsForBlock', () => {
  it('returns every quest, unchanged order, when on time', () => {
    const quests = [makeQuest('a', 1), makeQuest('b', 2), makeQuest('c', 3)];
    const byId = new Map(quests.map((q) => [q.id, q]));

    const result = selectQuestsForBlock(['a', 'b', 'c'], byId, 0);

    assert.deepEqual(result.map((q) => q.id), ['a', 'b', 'c']);
  });

  it('drops the single least-urgent quest after crossing the first late threshold', () => {
    const quests = [makeQuest('a', 1), makeQuest('b', 2), makeQuest('c', 3)];
    const byId = new Map(quests.map((q) => [q.id, q]));

    const result = selectQuestsForBlock(['a', 'b', 'c'], byId, 12);

    assert.deepEqual(result.map((q) => q.id), ['a', 'b']);
  });

  it('drops two quests after crossing two late thresholds', () => {
    const quests = [makeQuest('a', 1), makeQuest('b', 2), makeQuest('c', 3)];
    const byId = new Map(quests.map((q) => [q.id, q]));

    const result = selectQuestsForBlock(['a', 'b', 'c'], byId, 25);

    assert.deepEqual(result.map((q) => q.id), ['a']);
  });

  it('never drops below one quest, however late the block is', () => {
    const quests = [makeQuest('a', 1), makeQuest('b', 2)];
    const byId = new Map(quests.map((q) => [q.id, q]));

    const result = selectQuestsForBlock(['a', 'b'], byId, 999);

    assert.equal(result.length, 1);
    assert.equal(result.at(0)?.id, 'a');
  });

  it('excludes quests with status "waiting" regardless of lateness', () => {
    const quests = [makeQuest('a', 1), makeQuest('b', 2, 'waiting')];
    const byId = new Map(quests.map((q) => [q.id, q]));

    const result = selectQuestsForBlock(['a', 'b'], byId, 0);

    assert.deepEqual(result.map((q) => q.id), ['a']);
  });

  it('preserves the variant\'s original order among the quests that are kept', () => {
    // Variant order is a, b, c — urgency order is b (1), c (2), a (3).
    const quests = [makeQuest('a', 3), makeQuest('b', 1), makeQuest('c', 2)];
    const byId = new Map(quests.map((q) => [q.id, q]));

    const result = selectQuestsForBlock(['a', 'b', 'c'], byId, 12);

    // One tier crossed -> drop the least urgent (a) -> kept: b, c.
    // Display order must stay "b, c" (the original variant order), not
    // re-sorted by urgency.
    assert.deepEqual(result.map((q) => q.id), ['b', 'c']);
  });

  it('respects custom late thresholds', () => {
    const quests = [makeQuest('a', 1), makeQuest('b', 2)];
    const byId = new Map(quests.map((q) => [q.id, q]));

    const result = selectQuestsForBlock(['a', 'b'], byId, 5, [3, 6]);

    assert.deepEqual(result.map((q) => q.id), ['a']);
  });
});

describe('minutesLate', () => {
  it('is 0 exactly on time', () => {
    const now = new Date(2026, 0, 1, 12, 0, 0);
    assert.equal(minutesLate('12:00', now), 0);
  });

  it('is positive when past the scheduled time', () => {
    const now = new Date(2026, 0, 1, 12, 15, 0);
    assert.equal(minutesLate('12:00', now), 15);
  });

  it('is negative when before the scheduled time', () => {
    const now = new Date(2026, 0, 1, 11, 45, 0);
    assert.equal(minutesLate('12:00', now), -15);
  });
});

describe('neglectMotivation', () => {
  const now = new Date(2026, 0, 15);

  it('returns undefined when the quest has no motivation note', () => {
    const quest = makeQuest('a', 1);
    assert.equal(neglectMotivation(quest, now), undefined);
  });

  it('returns the note when the quest has never been completed', () => {
    const quest = { ...makeQuest('a', 1), motivation: 'mais energia no resto do dia' };
    assert.equal(neglectMotivation(quest, now), 'mais energia no resto do dia');
  });

  it('returns undefined when completed recently (below the threshold)', () => {
    const quest = {
      ...makeQuest('a', 1),
      motivation: 'mais energia no resto do dia',
      lastCompletedAt: new Date(2026, 0, 10).toISOString(), // 5 days ago
    };
    assert.equal(neglectMotivation(quest, now, 14), undefined);
  });

  it('returns the note when completed longer ago than the threshold', () => {
    const quest = {
      ...makeQuest('a', 1),
      motivation: 'mais energia no resto do dia',
      lastCompletedAt: new Date(2025, 11, 1).toISOString(), // 45 days ago
    };
    assert.equal(neglectMotivation(quest, now, 14), 'mais energia no resto do dia');
  });

  it('respects a custom threshold', () => {
    const quest = {
      ...makeQuest('a', 1),
      motivation: 'mais energia no resto do dia',
      lastCompletedAt: new Date(2026, 0, 10).toISOString(), // 5 days ago
    };
    assert.equal(neglectMotivation(quest, now, 3), 'mais energia no resto do dia');
  });
});

describe('isBlockActiveNow', () => {
  const at = (h: number, m: number) => new Date(2026, 0, 15, h, m);

  it('opens 15 minutes early and stays open for 2 hours after the start', () => {
    assert.equal(isBlockActiveNow('12:00', at(11, 44)), false);
    assert.equal(isBlockActiveNow('12:00', at(11, 45)), true);
    assert.equal(isBlockActiveNow('12:00', at(12, 0)), true);
    assert.equal(isBlockActiveNow('12:00', at(13, 59)), true);
    assert.equal(isBlockActiveNow('12:00', at(14, 0)), false);
  });
});
