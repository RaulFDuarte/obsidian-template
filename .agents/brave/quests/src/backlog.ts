/**
 * Backlog rules: which "parked" items (today, the Brave tab groups synced by
 * flow-brave) deserve a card on the home screen, and how postponing one
 * pushes it out of sight.
 *
 * Pure like rulesEngine.ts — dates come in as parameters, nothing is read
 * from the clock or storage — so the same rules hold on any surface that
 * gets backlog data (Brave new tab today, a smartwatch later). Where the
 * data comes from is flowBrave.ts's job, not this module's.
 *
 * Product constraint carried over from types.ts: no effort signal here
 * either. A card is ranked only by how long it has been parked, never by how
 * big it looks (tab count, size, estimates) — that kind of label tends to cause
 * anticipatory paralysis.
 */

import type { Quest } from './types.ts';

export interface BacklogItem {
  id: string;
  /** A Brave tab group (note in Prática/Tarefas/Brave) or an undated task of
   * Projetos, which becomes a group when opened. Missing = group. */
  kind?: 'group' | 'task';
  title: string;
  /** The open task right above it in Projetos, for tasks inside an epic. */
  epic?: string;
  /** Optional grouping shown on the card (note frontmatter `categoria:`). */
  category?: string;
  /** Optional *why* (note frontmatter `motivo:`), surfaced through
   * rulesEngine.neglectMotivation, same as Quest.motivation. */
  motivation?: string;
  /** ISO 8601 — best known "last time the user touched it". */
  lastTouchedAt: string;
  /** "YYYY-MM-DD" — hidden until this day. Undefined = eligible now. */
  reviewOn?: string;
  /** How many times in a row it was postponed — picks the next interval. */
  postponeCount: number;
  /** Elo rating from the user's own pairwise orderings (see rankMatches).
   * PRIORITY_DEFAULT when never ranked. */
  priority: number;
  /** Free-text notes the user jotted while working on it, oldest first. */
  notes: BacklogNote[];
  /** The tab group was deleted in Brave and waits for the user's call
   * (done, reopen, keep as a mission): its task is `[/]` meanwhile. */
  deleted?: DeletedGroup;
}

export interface DeletedGroup {
  /** Tabs the note still keeps (they come back on reopen). */
  tabs: number;
  /** ISO 8601 — when the service saw the group gone. */
  since: string;
}

export interface BacklogNote {
  /** "YYYY-MM-DD HH:mm", local time — as written in the Obsidian note. */
  at: string;
  text: string;
}

/** Days hidden after the 1st, 2nd and 3rd+ postpone in a row. Growing on
 * purpose: something postponed again and again should stop nagging daily,
 * but never vanish for good (the last step repeats). */
export const POSTPONE_STEPS_DAYS = [3, 7, 30] as const;
/** Same ladder, shorter, for high-priority items (isHighPriority): what the
 * user ranked as important shouldn't drop out of sight for a month. */
export const POSTPONE_STEPS_HIGH_PRIORITY_DAYS = [2, 4, 14] as const;

/**
 * Priority is an Elo rating built from small, local judgments: the user
 * reorders the handful of cards on screen, and each pair whose order they
 * changed counts as one "match" (the card moved above wins). Many small
 * comparisons add up to a global ranking without ever asking the user to
 * rank the whole backlog — the "amostragem + ranking leve" idea.
 */
export const PRIORITY_DEFAULT = 1500;
const ELO_K = 32;
/** How much priority weighs against staleness when picking cards: 20 Elo
 * points count as one day parked, so a 100-point favourite surfaces like an
 * item parked 5 days longer. Small on purpose — staleness stays the main
 * signal, priority tilts it. */
export const PRIORITY_POINTS_PER_DAY = 20;

export interface Match {
  winner: string;
  loser: string;
}

/**
 * Every pair of a confirmed comparison: each card beats every card below it.
 * The comparison box is the only source of judgments — the order of the
 * cards on screen came from the app, so it is never read as one. Pairs are
 * listed top-down (a/b, a/c, …, b/c, …), the order rankMatches applies them.
 */
export function orderMatches(order: readonly string[]): Match[] {
  const matches: Match[] = [];
  for (let i = 0; i < order.length; i++) {
    for (let j = i + 1; j < order.length; j++) matches.push({ winner: order[i]!, loser: order[j]! });
  }
  return matches;
}

/** New ratings after the matches, applied in order (standard Elo, K=32),
 * rounded to integers because they're stored as plain frontmatter numbers.
 * Only ids that took part are in the result. */
export function rankMatches(ratings: ReadonlyMap<string, number>, matches: readonly Match[]): Map<string, number> {
  const next = new Map<string, number>();
  const get = (id: string) => next.get(id) ?? ratings.get(id) ?? PRIORITY_DEFAULT;
  for (const { winner, loser } of matches) {
    const rw = get(winner);
    const rl = get(loser);
    const expected = 1 / (1 + 10 ** ((rl - rw) / 400));
    next.set(winner, rw + ELO_K * (1 - expected));
    next.set(loser, rl - ELO_K * (1 - expected));
  }
  return new Map([...next].map(([id, rating]) => [id, Math.round(rating)]));
}

/** Place of each item in the whole backlog by priority, 1 = highest
 * ("#3 de 41"). Ties share a place (1 + how many are strictly above), so
 * an unranked backlog doesn't invent an order. */
export function priorityRanks(items: readonly Pick<BacklogItem, 'id' | 'priority'>[]): Map<string, number> {
  const sorted = items.map((item) => item.priority).sort((a, b) => b - a);
  return new Map(items.map((item) => [item.id, sorted.findIndex((p) => p === item.priority) + 1]));
}

/** Top quartile of the backlog by priority — and actually ranked above the
 * default, so an unranked backlog (everyone at 1500) has no "high" items. */
export function isHighPriority(item: Pick<BacklogItem, 'priority'>, all: readonly Pick<BacklogItem, 'priority'>[]): boolean {
  if (item.priority <= PRIORITY_DEFAULT || all.length === 0) return false;
  const sorted = all.map((other) => other.priority).sort((a, b) => b - a);
  const cutoff = sorted[Math.max(0, Math.ceil(sorted.length / 4) - 1)]!;
  return item.priority >= cutoff;
}

/** Local calendar date as "YYYY-MM-DD" — the format every date in this
 * module uses, so plain string comparison orders them. */
export function localDate(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  // Noon avoids DST edges turning "+1 day" into the same day or two days.
  return localDate(new Date(y ?? 1970, (m ?? 1) - 1, (d ?? 1) + days, 12));
}

/** New review date and count after one more postpone, counted from `today`. */
export function nextPostpone(
  item: Pick<BacklogItem, 'postponeCount'>,
  today: string,
  highPriority = false
): { reviewOn: string; postponeCount: number } {
  const steps = highPriority ? POSTPONE_STEPS_HIGH_PRIORITY_DAYS : POSTPONE_STEPS_DAYS;
  const step = steps[Math.min(item.postponeCount, steps.length - 1)]!;
  return { reviewOn: addDays(today, step), postponeCount: item.postponeCount + 1 };
}

/** Items that may show up today: never postponed, or postponed until today
 * or earlier. A postpone with a time ("2026-12-05 14:30") waits for that time
 * (`now`); a date alone is open from the start of the day. A deleted group
 * isn't a card: it waits apart (deletedQueue). */
export function eligibleItems(items: readonly BacklogItem[], today: string, now?: Date): BacklogItem[] {
  const pad = (n: number) => String(n).padStart(2, '0');
  const limit = now ? `${today} ${pad(now.getHours())}:${pad(now.getMinutes())}` : today;
  return items.filter((item) => item.deleted === undefined && (item.reviewOn === undefined || item.reviewOn <= limit));
}

/** Groups deleted in Brave waiting for the user's call, the oldest deletion
 * first: the column asks about one at a time. */
export function deletedQueue(items: readonly BacklogItem[]): BacklogItem[] {
  return items.filter((item) => item.deleted !== undefined).sort((a, b) => a.deleted!.since.localeCompare(b.deleted!.since));
}

/** "agora", "há 5 min", "há 3 h", "há 2 dias": how long ago, for a moment like a deletion. */
export function agoLabel(iso: string, now: Date): string {
  const minutes = Math.floor((now.getTime() - new Date(iso).getTime()) / 60000);
  if (minutes < 1) return 'agora';
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `há ${hours} h`;
  const days = Math.floor(hours / 24);
  return days === 1 ? 'há 1 dia' : `há ${days} dias`;
}

/** Whole days since `iso`, as fractional days (selection only compares them). */
const daysSince = (iso: string, now: Date) => (now.getTime() - new Date(iso).getTime()) / (24 * 60 * 60 * 1000);

/** How much an item asks for attention right now: days parked, tilted by
 * priority (PRIORITY_POINTS_PER_DAY). Higher comes first. */
export function selectionScore(item: Pick<BacklogItem, 'lastTouchedAt' | 'priority'>, now: Date): number {
  return daysSince(item.lastTouchedAt, now) + (item.priority - PRIORITY_DEFAULT) / PRIORITY_POINTS_PER_DAY;
}

/** Window `turn` of `count` items over `ranked`, wrapping around. Every
 * item shows up once per ceil(n / count) views; turn 0 starts at the top. */
export function rotateWindow<T>(ranked: readonly T[], turn: number, count: number): T[] {
  if (ranked.length <= count) return [...ranked];
  const start = (Math.max(0, turn) * count) % ranked.length;
  return Array.from({ length: count }, (_, offset) => ranked[(start + offset) % ranked.length]!);
}

/**
 * The cards for one home-screen view.
 *
 * Eligible items are ranked by selectionScore (ties by title, so the order
 * is fully deterministic). `turn` is how many views were already shown
 * today: each view takes the next window (rotateWindow), so reopening the
 * new tab cycles through the whole backlog instead of showing the same few
 * forever — and the first view of the day starts from the top.
 */
export function pickBacklogCards(items: readonly BacklogItem[], today: string, turn: number, now: Date, count = 7): BacklogItem[] {
  const ranked = eligibleItems(items, today, now).sort(
    (a, b) => selectionScore(b, now) - selectionScore(a, now) || a.title.localeCompare(b.title)
  );
  return rotateWindow(ranked, turn, count);
}

/** "parado há 3 dias" style label, in whole local calendar days. */
export function parkedLabel(lastTouchedAt: string, now: Date): string {
  const days = Math.round(
    (new Date(`${localDate(now)}T12:00`).getTime() - new Date(`${localDate(new Date(lastTouchedAt))}T12:00`).getTime()) /
      (24 * 60 * 60 * 1000)
  );
  if (days <= 0) return 'mexido hoje';
  if (days === 1) return 'parado desde ontem';
  if (days < 14) return `parado há ${days} dias`;
  if (days < 60) return `parado há ${Math.floor(days / 7)} semanas`;
  if (days < 730) return `parado há ${Math.floor(days / 30)} meses`;
  return `parado há ${Math.floor(days / 365)} anos`;
}

/** Elapsed focus time as "m:ss", or "h:mm:ss" from one hour on. */
export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/**
 * A backlog item seen as a side quest, so it can go through the same
 * screens and rules as routine quests (QuestScreen, neglectMotivation).
 * "Last touched" stands in for "last completed": a parked item has no
 * completion, and being touched is what resets its neglect.
 */
export function asQuest(item: BacklogItem): Quest {
  return {
    id: item.id,
    title: item.title,
    type: 'side',
    status: 'pending',
    urgencyRank: 0,
    lastCompletedAt: item.lastTouchedAt,
    ...(item.motivation === undefined ? {} : { motivation: item.motivation }),
  };
}
