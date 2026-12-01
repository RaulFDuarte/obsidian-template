/**
 * The top bar's favorites are the Brave bookmarks bar: its own links (no
 * folders, nothing inside them), in the browser's order. Brave stays the
 * owner: adding, renaming or removing one is done there, and reordering on
 * the top bar moves the bookmark on the bar. Pure rules here; the browser
 * side is useFavorites.ts.
 *
 * Keys: 1-9 and 0 open the first ten, Shift+1..0 the 11th to 20th, wherever
 * they are shown (on the bar or behind the "+N").
 */

/** A node of the bookmarks bar, as chrome.bookmarks gives it. */
export interface BarNode {
  id: string;
  title: string;
  /** Absent on folders. */
  url?: string | undefined;
}

export interface Favorite {
  id: string;
  title: string;
  url: string;
}

/** Bookmarklets can't run from the new tab (its CSP blocks javascript: URLs): they stay on the bar only. */
const openable = (url: string) => !/^javascript:/i.test(url);

/** The bar's links, in order, with a name for the untitled ones. */
export function favoritesOf(children: readonly BarNode[]): Favorite[] {
  return children
    .filter((node): node is BarNode & { url: string } => typeof node.url === 'string' && openable(node.url))
    .map((node) => ({ id: node.id, title: node.title.trim() || hostOf(node.url), url: node.url }));
}

const hostOf = (url: string) => {
  try {
    return new URL(url).host.replace(/^www\./, '');
  } catch {
    return url;
  }
};

/** The key shown on a favorite's tile, for the first 20. */
export function shortcutLabel(index: number): string | undefined {
  if (index < 0 || index >= 20) return undefined;
  const digit = String((index % 10) + 1).slice(-1); // 10 -> "0"
  return index < 10 ? digit : `⇧${digit}`;
}

/**
 * The favorite a key opens: Digit1..Digit9, Digit0 for the first ten, the
 * same with Shift for the next ten. By physical key (`code`), because
 * Shift+digit types a different character on each layout.
 */
export function indexForKey(code: string, shift: boolean): number | undefined {
  const match = /^(?:Digit|Numpad)(\d)$/.exec(code);
  if (!match) return undefined;
  const digit = Number(match[1]);
  return (digit === 0 ? 9 : digit - 1) + (shift ? 10 : 0);
}

/**
 * Where to move a favorite on the bar so it lands at favorite position `to`
 * (folders and bookmarklets in between stay where they are): the bookmark id
 * and the index for chrome.bookmarks.move, which counts positions as before
 * the move (so moving right goes past the target).
 */
export function barMove(children: readonly BarNode[], from: number, to: number): { id: string; index: number } | undefined {
  const favorites = favoritesOf(children);
  const moving = favorites[from];
  const target = favorites[to];
  if (!moving || !target || from === to) return undefined;
  const at = children.findIndex((node) => node.id === target.id);
  return { id: moving.id, index: to > from ? at + 1 : at };
}

export function moved<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  const [item] = next.splice(from, 1);
  if (item !== undefined) next.splice(to, 0, item);
  return next;
}

/** A URL compared loosely: no "www.", no trailing slash, host in lowercase. */
export function urlKey(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.protocol}//${parsed.host.toLowerCase().replace(/^www\./, '')}${parsed.pathname.replace(/\/+$/, '')}${parsed.search}${parsed.hash}`;
  } catch {
    return url.trim();
  }
}

/** The old config apps that are not on the bar yet (each URL once), in order: what the one-time migration adds. */
export function appsToMigrate<T extends { url: string }>(apps: readonly T[], bar: readonly BarNode[]): T[] {
  const seen = new Set(bar.filter((node) => node.url).map((node) => urlKey(node.url!)));
  return apps.filter((app) => {
    const key = urlKey(app.url);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Favorites on the top bar are 10 to 20 (config "Favoritos no topo"). */
export const FAVORITES_MIN = 10;
export const FAVORITES_MAX = 20;
export const clampFavorites = (count: number) => Math.min(FAVORITES_MAX, Math.max(FAVORITES_MIN, Math.round(count)));
