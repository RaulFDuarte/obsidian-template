import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createQuestSession,
  currentQuest,
  applyQuestAction,
  isSessionComplete,
  queueFromVariant,
  startNewDay,
  toggleDone,
} from '../src/questSession.ts';
import type { Quest, QuestStatus } from '../src/types.ts';

function makeQuest(id: string, status: QuestStatus = 'pending'): Quest {
  return { id, title: id, type: 'side', status, urgencyRank: 1 };
}

function seedSession(ids: string[]) {
  const quests = ids.map((id) => makeQuest(id));
  return createQuestSession(ids, new Map(quests.map((q) => [q.id, q])));
}

const NOW = new Date(2026, 0, 15);

describe('questSession', () => {
  it('starts with the first quest in the variant order as current', () => {
    const session = seedSession(['a', 'b', 'c']);
    assert.equal(currentQuest(session)?.id, 'a');
  });

  it('marks a quest done and advances to the next one', () => {
    const session = seedSession(['a', 'b']);
    const next = applyQuestAction(session, 'done', NOW);

    assert.equal(currentQuest(next)?.id, 'b');
    assert.equal(next.questsById.get('a')?.status, 'done');
  });

  it('stamps lastCompletedAt when marking a quest done, but not on skip/snooze', () => {
    const session = seedSession(['a', 'b']);
    const doneNext = applyQuestAction(session, 'done', NOW);
    assert.equal(doneNext.questsById.get('a')?.lastCompletedAt, NOW.toISOString());

    const skippedNext = applyQuestAction(session, 'skipped', NOW);
    assert.equal(skippedNext.questsById.get('a')?.lastCompletedAt, undefined);
  });

  it('marks a quest skipped and advances, without completing it', () => {
    const session = seedSession(['a', 'b']);
    const next = applyQuestAction(session, 'skipped', NOW);

    assert.equal(currentQuest(next)?.id, 'b');
    assert.equal(next.questsById.get('a')?.status, 'skipped');
  });

  it('snoozing re-queues the quest to the back instead of removing it', () => {
    const session = seedSession(['a', 'b', 'c']);
    const next = applyQuestAction(session, 'snoozed', NOW);

    assert.deepEqual(next.queue, ['b', 'c', 'a']);
    assert.equal(next.questsById.get('a')?.status, 'snoozed');
  });

  it('snoozing the only remaining quest keeps it current', () => {
    const session = seedSession(['a']);
    const next = applyQuestAction(session, 'snoozed', NOW);

    assert.deepEqual(next.queue, ['a']);
    assert.equal(currentQuest(next)?.id, 'a');
  });

  it('reports the session complete once every quest has been done/skipped', () => {
    let session = seedSession(['a', 'b']);
    assert.equal(isSessionComplete(session), false);

    session = applyQuestAction(session, 'done', NOW);
    session = applyQuestAction(session, 'skipped', NOW);

    assert.equal(isSessionComplete(session), true);
    assert.equal(currentQuest(session), undefined);
  });

  it('is a no-op when applying an action after the session is already complete', () => {
    let session = seedSession(['a']);
    session = applyQuestAction(session, 'done', NOW);

    const after = applyQuestAction(session, 'done', NOW);

    assert.equal(after, session);
  });
});

describe('queueFromVariant', () => {
  it('keeps pending and snoozed quests, in variant order', () => {
    const questsById = new Map([
      ['a', makeQuest('a', 'pending')],
      ['b', makeQuest('b', 'snoozed')],
      ['c', makeQuest('c', 'pending')],
    ]);
    assert.deepEqual(queueFromVariant(['a', 'b', 'c'], questsById), ['a', 'b', 'c']);
  });

  it('drops done, skipped, and waiting quests', () => {
    const questsById = new Map([
      ['a', makeQuest('a', 'done')],
      ['b', makeQuest('b', 'skipped')],
      ['c', makeQuest('c', 'waiting')],
      ['d', makeQuest('d', 'pending')],
    ]);
    assert.deepEqual(queueFromVariant(['a', 'b', 'c', 'd'], questsById), ['d']);
  });

  it('drops ids missing from questsById', () => {
    const questsById = new Map([['a', makeQuest('a', 'pending')]]);
    assert.deepEqual(queueFromVariant(['a', 'missing'], questsById), ['a']);
  });
});

describe('startNewDay', () => {
  it('reopens every finished quest but keeps waiting ones and the history', () => {
    const base = { title: 't', type: 'side', urgencyRank: 1 } as const;
    const quests = startNewDay([
      { ...base, id: 'a', status: 'done', lastCompletedAt: '2026-11-29T12:00:00.000Z' },
      { ...base, id: 'b', status: 'skipped' },
      { ...base, id: 'c', status: 'snoozed' },
      { ...base, id: 'd', status: 'waiting' },
      { ...base, id: 'e', status: 'pending' },
    ]);
    assert.deepEqual(quests.map((q) => q.status), ['pending', 'pending', 'pending', 'waiting', 'pending']);
    assert.equal(quests[0]!.lastCompletedAt, '2026-11-29T12:00:00.000Z');
  });
});

describe('toggleDone', () => {
  it('checks off with a timestamp and unchecks back to pending', () => {
    const quest = { id: 'a', title: 't', type: 'side', urgencyRank: 1, status: 'pending' } as const;
    const done = toggleDone(quest, new Date('2026-11-30T12:30:00.000Z'));
    assert.equal(done.status, 'done');
    assert.equal(done.lastCompletedAt, '2026-11-30T12:30:00.000Z');
    assert.equal(toggleDone(done, new Date()).status, 'pending');
  });
});
