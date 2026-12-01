/**
 * Core domain types for the Quests app. Routine blocks and quests come from
 * the vault note Prática/Rotinas.md (see flowBrave.fetchRoutine and the
 * service's fontes/rotina.mjs for the note format).
 *
 * Design decisions baked into this file:
 *
 * 1. QuestStatus has five states: pending, done, skipped, snoozed, waiting.
 *    'waiting' is new versus the original 4-state idea — it models a quest
 *    blocked on someone/something else (inherited from the old GTD "Waiting
 *    For" list). Waiting quests are excluded from active blocks entirely
 *    until manually moved back to 'pending'.
 *
 * 2. Quest deliberately has NO effort/energy field. This is an explicit
 *    product constraint, not an oversight: surfacing an effort/energy
 *    estimate tends to cause anticipatory paralysis.
 *    Urgency is the only signal the rules engine uses, and it is inferred
 *    from context (lateness), not self-reported.
 *
 * 3. `urgencyRank` is a plain number (lower = more urgent) rather than an
 *    enum ('low'/'medium'/'high'). A number sorts trivially; today it is the
 *    task's position in its block in Rotinas.md.
 */

export type QuestStatus = 'pending' | 'done' | 'skipped' | 'snoozed' | 'waiting';

export type QuestType = 'main' | 'side';

export interface Quest {
  id: string;
  title: string;
  type: QuestType;
  status: QuestStatus;

  /** Lower number = higher urgency: the task's position in its block in
   * Rotinas.md. */
  urgencyRank: number;

  /** ISO 8601 date of the last time this quest was completed. Undefined if
   * never completed. Comes from the routine history the service keeps
   * (Recursos/Rotinas/historico.csv), and is stamped locally by
   * `applyQuestAction('done')`. Feeds `rulesEngine.neglectMotivation`. */
  lastCompletedAt?: string;

  /** Free-text note on what/who this is blocked on. Only meaningful when
   * status === 'waiting'. */
  waitingOn?: string;

  /** Short, user-authored reminder of *why* this quest matters — e.g. "corpo
   * solto = mais energia focada no resto do dia". Optional, and
   * deliberately small in scope: shown only when the quest has gone
   * unusually long without being done (see rulesEngine.neglectMotivation),
   * as a gentle nudge, not a persistent label on every quest. This is NOT
   * the effort/energy indicator ruled out elsewhere in this file — it's
   * about *why*, never about *how much it costs*. */
  motivation?: string;
}

/** Slug of the block's heading in Rotinas.md ("## Almoço 12:00" > "almoco"). */
export type BlockId = string;

/**
 * A named subset+order of quests for a block — e.g. a "short lunch" variant
 * with only the essentials, versus the full lunch routine.
 */
export interface BlockVariant {
  id: string;
  label: string;

  /** Quest ids in this variant, in the exact order they should be presented.
   * This order is the "gold": it encodes the lowest-friction sequence, per
   * the original brief — never re-sort this array for display. */
  questIds: string[];
}

export interface Block {
  id: BlockId;
  label: string;

  /** Scheduled start time, "HH:mm" 24h local time (today's, when it was postponed). */
  scheduledStart: string;

  /** The note's time, when the block was postponed today (A in Hoje). */
  originalStart?: string;

  variants: BlockVariant[];

  /** Which variant is currently active/selected. Defaults to the first
   * variant when a block is created. */
  activeVariantId: string;
}
