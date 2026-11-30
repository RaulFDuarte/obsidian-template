/**
 * Rules engine.
 *
 * Everything here is a pure function: no I/O, no framework, no global state.
 * That's a deliberate KISS/SOLID choice (Single Responsibility: this module
 * only decides "what to show", never how to render it or where quests are
 * stored) — it's what makes this logic testable in isolation and reusable
 * unchanged by any screen: the Brave new tab today, a watch later.
 */

import type { Quest } from './types.ts';

/**
 * Decide which quests from a block variant should actually be shown right
 * now, given how late the block is starting.
 *
 * Behavior:
 * - On time or early (lateMinutes <= 0): every quest is shown, in the
 *   variant's original order (that order is the "gold" — never re-sorted).
 * - Late: quests are dropped one at a time, least-urgent first, as
 *   `lateMinutes` crosses each threshold in `lateThresholdsMinutes`.
 * - Quests already in 'waiting' status are always excluded — they don't
 *   belong in an active block regardless of timing.
 * - At least one quest is always kept, however late the block is starting,
 *   so the block never ends up empty.
 *
 * @param variantQuestIds - quest ids for the active block variant, in
 *   presentation order.
 * @param questsById - lookup for full quest data.
 * @param lateMinutes - minutes past the block's scheduled start. 0 or
 *   negative means on time / early.
 * @param lateThresholdsMinutes - minute marks at which one more quest gets
 *   dropped. Defaults to [10, 20, 30]: e.g. 12 minutes late crosses the
 *   first threshold and drops the single least-urgent quest; 25 minutes
 *   crosses two thresholds and drops the two least-urgent.
 */
export function selectQuestsForBlock(
  variantQuestIds: string[],
  questsById: Map<string, Quest>,
  lateMinutes: number,
  lateThresholdsMinutes: number[] = [10, 20, 30]
): Quest[] {
  const activeQuests = variantQuestIds
    .map((id) => questsById.get(id))
    .filter((quest): quest is Quest => quest !== undefined && quest.status !== 'waiting');

  if (lateMinutes <= 0) {
    return activeQuests;
  }

  const tiersCrossed = lateThresholdsMinutes.filter((threshold) => lateMinutes >= threshold).length;

  // Rank by urgency (ascending = most urgent first) purely to decide what to
  // drop. This ranking is never used for display order — see the docstring.
  const rankedByUrgency = [...activeQuests].sort((a, b) => a.urgencyRank - b.urgencyRank);
  const keepCount = Math.max(1, rankedByUrgency.length - tiersCrossed);
  const keptIds = new Set(rankedByUrgency.slice(0, keepCount).map((quest) => quest.id));

  return activeQuests.filter((quest) => keptIds.has(quest.id));
}

/**
 * How many minutes past `scheduledStart` ("HH:mm", 24h local time) `now`
 * is. Negative means early, 0 means exactly on time. `now` is a parameter
 * rather than read internally (`new Date()`) so this stays pure and
 * testable — the system clock is a boundary the caller (App.tsx) crosses,
 * not this module.
 */
export function minutesLate(scheduledStart: string, now: Date): number {
  const [hours, minutes] = scheduledStart.split(':').map(Number);
  const scheduled = new Date(now);
  scheduled.setHours(hours ?? 0, minutes ?? 0, 0, 0);
  return Math.round((now.getTime() - scheduled.getTime()) / 60_000);
}

/**
 * The motivation nudge to show for a quest right now, or undefined if none
 * should be shown. A quest is "neglected" when it's never been completed,
 * or hasn't been completed in at least `thresholdDays` — in that case, and
 * only if the quest has a `motivation` note set, that note is returned.
 *
 * Deliberately simple and rule-based — no automatic rescheduling, no
 * priority change, nothing persisted. Just a small affective reminder shown
 * at the moment the quest is on screen, for routines
 * that quietly fall out of rotation during rough patches, with nothing
 * bringing them back to mind.
 *
 * Applies uniformly to every quest, not just "habit"-type ones — the
 * schema has no habit/one-off distinction (see types.ts), and adding one
 * just for this would be more schema than this feature needs. Easy to
 * narrow later (filter by a new field) if it turns out to be noisy for
 * one-off quests.
 */
export function neglectMotivation(quest: Quest, now: Date, thresholdDays = 14): string | undefined {
  if (quest.motivation === undefined) {
    return undefined;
  }

  if (quest.lastCompletedAt === undefined) {
    return quest.motivation;
  }

  const daysSinceCompleted = (now.getTime() - new Date(quest.lastCompletedAt).getTime()) / (24 * 60 * 60 * 1000);
  return daysSinceCompleted >= thresholdDays ? quest.motivation : undefined;
}

/**
 * Whether a block is "on" right now, for screens that show it only while it
 * matters (the Brave new tab puts an active block above the backlog).
 * Opens `leadMinutes` before `scheduledStart` — so it's there when the user
 * is wrapping up whatever came before — and stays open `windowMinutes`
 * after, well past the last lateness threshold of selectQuestsForBlock, so a
 * late start still finds it. Block has no end time in the schema (types.ts);
 * a fixed window is the smallest thing that works until one is needed.
 */
export function isBlockActiveNow(scheduledStart: string, now: Date, windowMinutes = 120, leadMinutes = 15): boolean {
  const late = minutesLate(scheduledStart, now);
  return late >= -leadMinutes && late < windowMinutes;
}
