/**
 * The address bar's rules (no browser here, so they can be tested): is what was typed an address or a
 * search, how suggestions from the browser's sources merge, and the omnibox-style inline completion.
 */

export type SuggestionKind = 'url' | 'search' | 'tab' | 'bookmark' | 'history' | 'top';

export interface Suggestion {
  kind: SuggestionKind;
  title: string;
  url: string;
  /** Search: the text to search for. */
  text?: string;
  /** Tab: where to switch to. */
  tabId?: number;
  windowId?: number;
}

export type Resolved = { kind: 'url'; url: string } | { kind: 'search'; text: string };

/** Schemes the bar navigates to; anything else (javascript:, data:...) is searched, never run. */
const SCHEMES = ['http', 'https', 'file', 'ftp', 'chrome', 'brave', 'about', 'chrome-extension'];
/** Two-letter endings that are files far more often than countries: "readme.md" is a search. */
const NOT_TLDS = new Set(['md', 'js', 'ts', 'cs', 'rb', 'go', 'py']);
const GENERIC_TLDS = new Set(['com', 'org', 'net', 'edu', 'gov', 'mil', 'int', 'info', 'biz', 'io', 'dev', 'app', 'ai', 'xyz', 'online', 'site', 'tech', 'store', 'blog', 'cloud', 'page', 'wiki', 'news', 'club', 'shop', 'name', 'pro', 'museum', 'coop', 'aero', 'tv', 'me', 'co']);

const isTld = (tld: string) => GENERIC_TLDS.has(tld) || (/^[a-z]{2}$/.test(tld) && !NOT_TLDS.has(tld)) || /^xn--[a-z0-9-]+$/.test(tld);
const PORT = '(?::\\d{1,5})?';
const REST = '(?:[/?#].*)?';
const LOCALHOST = new RegExp(`^localhost${PORT}${REST}$`, 'i');
const IPV4 = new RegExp(`^(?:\\d{1,3}\\.){3}\\d{1,3}${PORT}${REST}$`);
const IPV6 = new RegExp(`^\\[[0-9a-f:.]+\\]${PORT}${REST}$`, 'i');
const HOST_PORT = new RegExp(`^[a-z0-9-]+(?:\\.[a-z0-9-]+)*:\\d{1,5}${REST}$`, 'i');
const DOMAIN = new RegExp(`^((?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\\.)+)([a-z0-9-]+)${PORT}${REST}$`, 'i');

/** What Enter on `raw` does: go to an address, or search. Like the browser: a scheme, `localhost`, an IP, host:port or a domain with a TLD. */
export function resolveInput(raw: string): Resolved | undefined {
  const text = raw.trim();
  if (!text) return undefined;
  const search: Resolved = { kind: 'search', text };
  if (/\s/.test(text)) return search;
  const scheme = /^([a-z][a-z0-9+.-]*):(\/\/)?/i.exec(text);
  if (scheme && (scheme[2] || /^(about|brave|chrome):/i.test(text))) {
    const name = scheme[1]!.toLowerCase();
    if (!SCHEMES.includes(name)) return search;
    if (scheme[2]) return { kind: 'url', url: text };
    return { kind: 'url', url: name === 'about' ? text : `${name}://${text.slice(scheme[0].length)}` };
  }
  if (LOCALHOST.test(text) || IPV4.test(text) || IPV6.test(text) || HOST_PORT.test(text)) return { kind: 'url', url: `http://${text}` };
  const domain = DOMAIN.exec(text);
  if (domain && isTld(domain[2]!.toLowerCase())) return { kind: 'url', url: `https://${text}` };
  return search;
}

/** Same page, however it was written: no scheme, no "www.", no trailing slash, lower case. */
export function normalizeUrl(url: string): string {
  return url.trim().toLowerCase().replace(/^[a-z][a-z0-9+.-]*:\/\//, '').replace(/^www\./, '').replace(/\/+$/, '');
}

const fold = (text: string) => text.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '');

/** Every word of the query is in the title or the address (accents and case aside). */
export function matchesQuery(query: string, ...fields: string[]): boolean {
  const haystack = fold(fields.join(' '));
  return fold(query).split(/\s+/).filter(Boolean).every((term) => haystack.includes(term));
}

export interface Sources {
  tabs: Suggestion[];
  bookmarks: Suggestion[];
  /** In the order the browser ranks them. */
  history: Suggestion[];
  top: Suggestion[];
}

/** Pages of the extension itself (this page, the task pages) are never suggested. */
const own = (url: string) => url.startsWith('chrome-extension://');

/** An open tab beats a bookmark beats history beats the most visited; one row per page. */
export function mergeSources(query: string, sources: Sources, limit = 8): Suggestion[] {
  const seen = new Set<string>();
  const merged: Suggestion[] = [];
  for (const suggestion of [...sources.tabs, ...sources.bookmarks, ...sources.history, ...sources.top]) {
    const key = normalizeUrl(suggestion.url);
    if (own(suggestion.url) || seen.has(key)) continue;
    if (suggestion.kind !== 'history' && !matchesQuery(query, suggestion.title, suggestion.url)) continue;
    seen.add(key);
    merged.push(suggestion);
  }
  return merged.slice(0, limit);
}

/** The host a typed prefix can be completed to, from the first suggestion whose host starts with it. */
export function inlineHost(typed: string, suggestions: Suggestion[]): { host: string; url: string } | undefined {
  const prefix = typed.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '');
  if (!prefix || /[\s/?#:]/.test(prefix)) return undefined;
  for (const suggestion of suggestions) {
    let parsed: URL;
    try {
      parsed = new URL(suggestion.url);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(parsed.protocol)) continue;
    const host = parsed.host.replace(/^www\./, '');
    if (host.toLowerCase().startsWith(prefix) && host.length > prefix.length) return { host, url: `${parsed.origin}/` };
  }
  return undefined;
}

/**
 * The rows under the bar. The first one is what Enter does: the completed host if there is one, or
 * the typed address, or the search. A search row is always there unless the text is an address that
 * has a row of its own; the rest are the sources' pages.
 */
export function buildRows(typed: string, sources: Sources, limit = 8): Suggestion[] {
  const text = typed.trim();
  if (!text) return [];
  const pages = mergeSources(text, sources, limit);
  const search: Suggestion = { kind: 'search', title: `Pesquisar ${text}`, url: '', text };
  const resolved = resolveInput(text);
  const inline = inlineHost(text, pages);
  const lead: Suggestion[] = [];
  if (inline) lead.push({ kind: 'url', title: inline.host, url: inline.url }, search);
  else if (resolved?.kind === 'url') lead.push({ kind: 'url', title: resolved.url, url: resolved.url }, search);
  else lead.push(search);
  const taken = new Set(lead.map((row) => normalizeUrl(row.url)));
  return [...lead, ...pages.filter((row) => !taken.has(normalizeUrl(row.url)))].slice(0, limit + 2);
}

/** Text the browser takes for a row (what the bar shows when it has no inline part). */
export function rowTarget(row: Suggestion): Resolved {
  return row.kind === 'search' ? { kind: 'search', text: row.text ?? '' } : { kind: 'url', url: row.url };
}
