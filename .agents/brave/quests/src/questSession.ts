/**
 * Session logic for driving one active block through its queue of quests.
 *
 * Deliberately separate from any UI component (Single Responsibility):
 * QuestScreen.tsx only renders "here is the current quest, here are 3
 * buttons" — it has no idea what "snooze" actually does. All of that lives
 * here as pure state transitions, so it's testable without a DOM and
 * reusable unchanged if the shell around it changes later (a watch, say).
 */

import type { Quest, QuestStatus } from './types.ts';

export type QuestAction = 'done' | 'skipped' | 'snoozed';

export interface QuestSessionState {
  /** Ids still to be shown, in order. Index 0 is "up next". */
  readonly queue: readonly string[];
  /** Full quest data, kept up to date as actions are applied. */
  readonly questsById: ReadonlyMap<string, Quest>;
}

const STATUS_BY_ACTION: Record<QuestAction, QuestStatus> = {
  done: 'done',
  skipped: 'skipped',
  snoozed: 'snoozed',
};

/** Starts a session from a block variant's quest ids, in presentation order. */
export function createQuestSession(
  variantQuestIds: readonly string[],
  questsById: ReadonlyMap<string, Quest>
): QuestSessionState {
  return { queue: [...variantQuestIds], questsById: new Map(questsById) };
}

/**
 * Rebuilds a queue for a variant from quest status alone — for resuming a
 * session after a reload, when there's no in-memory queue order left to
 * restore (only quest status is persisted, as the checkboxes in Rotinas.md,
 * not the live session). 'pending' and 'snoozed' quests are still open;
 * done/skipped ones are dropped. Snooze's "goes to the back of the queue"
 * behavior (see applyQuestAction) isn't reconstructed here: a reload is a
 * natural point to fall back to plain variant order.
 */
export function queueFromVariant(variantQuestIds: readonly string[], questsById: ReadonlyMap<string, Quest>): string[] {
  return variantQuestIds.filter((id) => {
    const status = questsById.get(id)?.status;
    return status === 'pending' || status === 'snoozed';
  });
}

/** The quest that should be on screen right now, or undefined once the
 * session is finished. */
export function currentQuest(state: QuestSessionState): Quest | undefined {
  const id = state.queue[0];
  return id === undefined ? undefined : state.questsById.get(id);
}

/**
 * Applies the user's decision on the current quest and returns the next
 * session state. A no-op (returns the same state) if the session already
 * finished — callers don't need to guard against that themselves.
 *
 * Snooze semantics (small/medium decision, easy to revisit): re-queues the
 * quest to the back of *this session's* queue — a mechanical, same-day
 * reschedule, never a multi-day rebalancing. If it's the only quest left in
 * the queue, snoozing it just keeps it current: there's nothing else to
 * interleave it with; "Pular" is the escape hatch for that case.
 *
 * `now` is a required parameter (not read internally) for the same reason
 * as `rulesEngine.minutesLate` — it's only used to stamp `lastCompletedAt`
 * on a 'done' action, and passing it in keeps this module free of hidden
 * clock reads.
 */
export function applyQuestAction(state: QuestSessionState, action: QuestAction, now: Date): QuestSessionState {
  const [id, ...rest] = state.queue;
  if (id === undefined) {
    return state;
  }

  const quest = state.questsById.get(id);
  if (quest === undefined) {
    // Data inconsistency (id queued but missing from the map) — drop it
    // rather than throw, so one bad entry can't freeze the whole session.
    return { ...state, queue: rest };
  }

  const questsById = new Map(state.questsById);
  const updated: Quest = { ...quest, status: STATUS_BY_ACTION[action] };
  if (action === 'done') {
    updated.lastCompletedAt = now.toISOString();
  }
  questsById.set(id, updated);

  const queue = action === 'snoozed' ? [...rest, id] : rest;

  return { queue, questsById };
}

export function isSessionComplete(state: QuestSessionState): boolean {
  return state.queue.length === 0;
}

/**
 * Routine quests are daily: a new day starts every block over. Done,
 * skipped and snoozed go back to pending; 'waiting' stays (it's blocked on
 * someone else, which a new day doesn't fix). lastCompletedAt is kept, it's
 * history (see rulesEngine.neglectMotivation).
 */
export function startNewDay(quests: readonly Quest[]): Quest[] {
  return quests.map((quest) => (quest.status === 'waiting' || quest.status === 'pending' ? quest : { ...quest, status: 'pending' }));
}

/** Checks a quest off straight from the home screen (no session), or
 * unchecks it. Unchecking keeps lastCompletedAt: it was done at some point. */
export function toggleDone(quest: Quest, now: Date): Quest {
  return quest.status === 'done'
    ? { ...quest, status: 'pending' }
    : { ...quest, status: 'done', lastCompletedAt: now.toISOString() };
}
