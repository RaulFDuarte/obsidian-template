/**
 * Do dia rules: which of the day's reads a new tab shows, and the fixed /
 * rotating switch of each source. Pure, like watchLater.ts; the reads come
 * from fontes/dodia.mjs, the switch is saved in the config (`dailyFixed`).
 *
 * Every source is fetched once a day by the service; the page decides what
 * to show. Fixed ones always show (up to 9). Of the rotating ones, one at
 * random per new tab, so each source keeps coming back without a schedule.
 */

import type { Config, DailyRead } from './flowBrave.ts';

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

export const MAX_FIXED = 9;

/**
 * The reads of one new tab: the fixed ones (in the service's order, at most
 * 9) and one of the rotating ones, chosen by `random` (0 ≤ random < 1, drawn
 * once per tab). Only reads that came today count, so a failed source never
 * takes the rotating slot.
 */
export function pickDailyReads(reads: readonly DailyRead[], random: number): DailyRead[] {
  const fixed = reads.filter((read) => read.fixed).slice(0, MAX_FIXED);
  const rotating = reads.filter((read) => !read.fixed);
  const picked = rotating[Math.min(rotating.length - 1, Math.floor(Math.max(0, random) * rotating.length))];
  return picked ? [...fixed, picked] : fixed;
}

/**
 * Flips one source between fixed and rotating. Undefined when it would go
 * past 9 fixed (the caller says why), so the config never holds more.
 */
export function toggleFixed(config: Config, source: string): Config | undefined {
  if (config.dailyFixed.includes(source)) return { ...config, dailyFixed: config.dailyFixed.filter((other) => other !== source) };
  if (config.dailyFixed.length >= MAX_FIXED) return undefined;
  return { ...config, dailyFixed: [...config.dailyFixed, source] };
}

/** The feeds changed (edited or removed): a fixed feed keeps its switch under its new URL, a removed one leaves the list. */
export function withFeeds(config: Config, feeds: Config['feeds']): Config {
  const urls = new Set(feeds.map((feed) => feed.url));
  const before = new Set(config.feeds.map((feed) => feed.url));
  const gone = [...before].filter((url) => !urls.has(url));
  const added = [...urls].filter((url) => !before.has(url));
  const dailyFixed = config.dailyFixed
    .map((source) => (gone.length === 1 && added.length === 1 && source === gone[0] ? added[0]! : source))
    .filter((source) => DAILY_SOURCES.some((builtIn) => builtIn.id === source) || urls.has(source));
  return { ...config, feeds, dailyFixed: [...new Set(dailyFixed)] };
}
