/**
 * Do dia rules: which of the day's reads a new tab shows, and the three
 * states of each source (off, fixed, rotating). Pure, like watchLater.ts;
 * the reads come from fontes/dodia.mjs, the list of sources is saved in the
 * config (`daily`, one list for the built-in sources and the extra feeds).
 *
 * Only the sources that are on are fetched by the service. Fixed ones always show (up to
 * 9). Of the rotating ones, `dailyRotation` (1 by default) per new tab, drawn
 * at random, so each source keeps coming back without a schedule.
 */

import type { Config, DailyEntry, DailyRead, DailyState } from './flowBrave.ts';

/** The service's built-in sources (fontes/dodia.mjs LEITURAS), in its order. */
export const DAILY_SOURCES: readonly { id: string; name: string }[] = [
  { id: 'wikipedia', name: 'Wikipédia' },
  { id: 'leetcode', name: 'LeetCode' },
  { id: 'apod', name: 'NASA APOD' },
  { id: 'hn', name: 'Hacker News' },
  { id: 'inovacao', name: 'Inovação Tecnológica' },
  { id: 'fapesp', name: 'Pesquisa FAPESP' },
  { id: 'pragmatic', name: 'The Pragmatic Engineer' },
  { id: 'dotnet', name: '.NET Blog' },
  { id: 'quanta', name: 'Quanta' },
];

/** The two the deck recommends as fixed (fontes/dodia.mjs FIXAS_PADRAO); the rest start rotating. */
const DEFAULT_FIXED: readonly string[] = ['wikipedia', 'leetcode'];

export const MAX_FIXED = 9;
export const MIN_ROTATION = 1;
export const MAX_ROTATION = 5;

/**
 * The reads of one new tab: the fixed ones (in the service's order, at most
 * 9) and `count` of the rotating ones, consecutive from the one chosen by
 * `random` (0 ≤ random < 1, drawn once per tab; wraps around, never repeats).
 * Only reads that came today count, so a failed source never takes a rotating slot.
 */
export function pickDailyReads(reads: readonly DailyRead[], random: number, count = MIN_ROTATION): DailyRead[] {
  const fixed = reads.filter((read) => read.fixed).slice(0, MAX_FIXED);
  const rotating = reads.filter((read) => !read.fixed);
  if (rotating.length === 0) return fixed;
  const start = Math.min(rotating.length - 1, Math.floor(Math.max(0, random) * rotating.length));
  const take = Math.min(rotating.length, Math.max(0, Math.floor(count)));
  const picked = Array.from({ length: take }, (_, offset) => rotating[(start + offset) % rotating.length]!);
  return [...fixed, ...picked];
}

/** Display name of a source: the built-in one's, or the feed's own. */
export const entryName = (entry: DailyEntry): string => entry.name ?? DAILY_SOURCES.find((source) => source.id === entry.id)?.name ?? entry.id;

const countFixed = (daily: readonly DailyEntry[]) => daily.filter((entry) => entry.state === 'fixed').length;

const NEXT_STATE: Record<DailyState, DailyState> = { off: 'fixed', fixed: 'rotating', rotating: 'off' };

/**
 * Space on a source: off, then fixed, then rotating, then off again. Fixed
 * is skipped (`skippedFixed`) when 9 are fixed already, so the config never
 * holds more. Undefined when the source isn't in the list.
 */
export function cycleState(config: Config, id: string): { config: Config; skippedFixed: boolean } | undefined {
  const entry = config.daily.find((candidate) => candidate.id === id);
  if (!entry) return undefined;
  let next = NEXT_STATE[entry.state];
  const skippedFixed = next === 'fixed' && countFixed(config.daily) >= MAX_FIXED;
  if (skippedFixed) next = 'rotating';
  return { config: { ...config, daily: config.daily.map((candidate) => (candidate === entry ? { ...candidate, state: next } : candidate)) }, skippedFixed };
}

/** Deletes a source from the list (a built-in one can come back with `restoreDefaults`). */
export const removeEntry = (config: Config, id: string): Config => ({ ...config, daily: config.daily.filter((entry) => entry.id !== id) });

/** The built-in sources missing from the list. */
export const missingDefaults = (config: Config): typeof DAILY_SOURCES =>
  DAILY_SOURCES.filter((source) => !config.daily.some((entry) => entry.id === source.id));

/**
 * "Restaurar fontes padrão": puts every deleted built-in source back at the
 * end of the list, in its default state (the deck's two fixed, the rest
 * rotating). Sources still in the list keep their state and place.
 */
export function restoreDefaults(config: Config): { config: Config; restored: number } {
  const missing = missingDefaults(config);
  if (missing.length === 0) return { config, restored: 0 };
  let fixed = countFixed(config.daily);
  const restored = missing.map((source): DailyEntry => {
    const wantsFixed = DEFAULT_FIXED.includes(source.id) && fixed < MAX_FIXED;
    if (wantsFixed) fixed++;
    return { id: source.id, state: wantsFixed ? 'fixed' : 'rotating' };
  });
  return { config: { ...config, daily: [...config.daily, ...restored] }, restored: restored.length };
}

/** Adds an extra feed (rotating) or, with `id` of an existing feed, edits it keeping its state and place. */
export function saveFeed(config: Config, feed: { name: string; url: string }, id?: string): Config {
  const entry = (state: DailyState): DailyEntry => ({ id: feed.url, name: feed.name, url: feed.url, state });
  const at = id === undefined ? -1 : config.daily.findIndex((candidate) => candidate.id === id);
  const daily = at >= 0 ? config.daily.map((candidate, index) => (index === at ? entry(candidate.state) : candidate)) : [...config.daily, entry('rotating')];
  // A feed saved under an address already in the list is the same source: it isn't repeated.
  return { ...config, daily: dedupe(daily) };
}

const dedupe = (daily: readonly DailyEntry[]): DailyEntry[] => daily.filter((entry, index) => daily.findIndex((other) => other.id === entry.id) === index);

/** How many rotating reads show at once, kept between 1 and 5. */
export const clampRotation = (count: number): number => Math.min(MAX_ROTATION, Math.max(MIN_ROTATION, Math.round(count)));
