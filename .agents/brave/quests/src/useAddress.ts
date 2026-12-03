/**
 * The top bar's address bar: the text, the suggestions (history, bookmarks, open tabs and most visited,
 * through the browser's own APIs) and what Enter does. The rules are in address.ts. Permissions:
 * history, topSites, search (plus tabs and bookmarks, which the extension already has).
 */

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { buildRows, inlineHost, resolveInput, rowTarget, type Resolved, type Sources, type Suggestion } from './address.ts';
import type { Legend } from './sections.ts';

interface Tab { id?: number; windowId: number; title?: string; url?: string }
interface HistoryItem { title?: string; url?: string }
interface BookmarkItem { title: string; url?: string }
interface ChromeApi {
  tabs: {
    query: (query: object) => Promise<Tab[]>;
    update: (id: number | undefined, props: object) => Promise<unknown>;
    create: (props: object) => Promise<unknown>;
    getCurrent: () => Promise<Tab | undefined>;
    remove: (id: number) => Promise<unknown>;
  };
  windows: { update: (id: number, props: object) => Promise<unknown> };
  history?: { search: (query: object) => Promise<HistoryItem[]>; deleteUrl: (details: { url: string }) => Promise<unknown> };
  bookmarks?: { search: (query: string) => Promise<BookmarkItem[]> };
  topSites?: { get: () => Promise<HistoryItem[]> };
  search?: { query: (info: { text: string; disposition: 'CURRENT_TAB' | 'NEW_TAB' }) => Promise<unknown> };
}
const api = (): ChromeApi | undefined => (globalThis as { chrome?: ChromeApi }).chrome?.tabs ? (globalThis as unknown as { chrome: ChromeApi }).chrome : undefined;

const page = (kind: Suggestion['kind'], item: { title?: string | undefined; url?: string | undefined }): Suggestion[] =>
  item.url ? [{ kind, title: item.title || item.url, url: item.url }] : [];

/** Everything the browser knows about `text`; each source may be missing (permission) or fail. */
async function gather(chrome: ChromeApi, text: string): Promise<Sources> {
  const [tabs, bookmarks, history, top] = await Promise.all([
    chrome.tabs.query({}).catch(() => [] as Tab[]),
    chrome.bookmarks?.search(text).catch(() => [] as BookmarkItem[]) ?? [],
    chrome.history?.search({ text, maxResults: 30, startTime: 0 }).catch(() => [] as HistoryItem[]) ?? [],
    chrome.topSites?.get().catch(() => [] as HistoryItem[]) ?? [],
  ]);
  return {
    tabs: tabs.flatMap((tab) => page('tab', tab).map((row) => ({ ...row, ...(tab.id !== undefined ? { tabId: tab.id } : {}), windowId: tab.windowId }))),
    bookmarks: bookmarks.flatMap((item) => page('bookmark', item)),
    history: history.flatMap((item) => page('history', item)),
    top: top.flatMap((item) => page('top', item)),
  };
}

const LEGEND_IDLE: Legend = [
  [['Enter'], 'ir'],
  [['Alt', 'Enter'], 'nova aba'],
  [['Esc', '↓'], 'mosaico'],
];
const legendFor = (open: boolean, row: Suggestion | undefined): Legend => [
  [['Enter'], row?.kind === 'tab' ? 'mudar para a aba' : 'ir'],
  [['Alt', 'Enter'], 'nova aba'],
  ...(open ? ([[['↑', '↓'], 'sugestões']] as Legend) : []),
  ...(row?.kind === 'history' || row?.kind === 'top' ? ([[['Shift', 'Del'], 'esquecer']] as Legend) : []),
  [['Esc'], open ? 'fechar' : 'mosaico'],
];

/** The tab opens on the bar once per page load: coming back from a screen must not take the keyboard. */
let autofocused = false;

export interface Address {
  inputRef: RefObject<HTMLInputElement | null>;
  /** What the input shows: the typed text plus the completed part (selected). */
  value: string;
  typedLength: number;
  rows: Suggestion[];
  selected: number;
  open: boolean;
  focused: boolean;
  legend: Legend;
  focus: () => void;
  autofocus: () => void;
  blur: () => void;
  setFocused: (focused: boolean) => void;
  onChange: (value: string, deleting: boolean) => void;
  onKey: (event: React.KeyboardEvent<HTMLInputElement>) => void;
  go: (row: Suggestion | undefined, inNewTab: boolean) => void;
  choose: (index: number) => void;
}

export function useAddress(): Address {
  const inputRef = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState('');
  const [sources, setSources] = useState<Sources>({ tabs: [], bookmarks: [], history: [], top: [] });
  const [selected, setSelected] = useState(0);
  const [closed, setClosed] = useState(false);
  const [focused, setFocused] = useState(false);
  const [completing, setCompleting] = useState(true);
  const latest = useRef(0);

  useEffect(() => {
    const chrome = api();
    const text = typed.trim();
    const mine = ++latest.current;
    if (!chrome || !text) return void setSources({ tabs: [], bookmarks: [], history: [], top: [] });
    void gather(chrome, text).then((found) => mine === latest.current && setSources(found));
  }, [typed]);

  const rows = buildRows(typed, sources);
  const inline = completing ? inlineHost(typed, rows.filter((row) => row.kind !== 'url' && row.kind !== 'search')) : undefined;
  // The completed part keeps the user's own prefix (case and all) and shows the host after it.
  const prefixLength = inline ? typed.replace(/^https?:\/\//i, '').replace(/^www\./i, '').length : 0;
  const value = inline ? typed + inline.host.slice(prefixLength) : typed;
  const open = focused && !closed && rows.length > 0;
  const at = Math.min(selected, Math.max(0, rows.length - 1));

  const focus = useCallback(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);
  const blur = useCallback(() => {
    inputRef.current?.blur();
    setTyped('');
    setClosed(false);
  }, []);

  // Called by the bar itself once its field exists: the page renders nothing while it loads, so a
  // hook-level effect would run before the input is mounted. Once per page load.
  const autofocus = useCallback(() => {
    if (autofocused || !inputRef.current || /[?&](missao|popup)\b/.test(location.search)) return;
    autofocused = true;
    inputRef.current.focus();
  }, []);

  const go = (row: Suggestion | undefined, inNewTab: boolean) => {
    const chrome = api();
    const target: Resolved | undefined = row ? rowTarget(row) : resolveInput(typed);
    if (!chrome || !target) return;
    if (row?.kind === 'tab' && row.tabId !== undefined && !inNewTab) {
      void (async () => {
        const here = await chrome.tabs.getCurrent();
        await chrome.tabs.update(row.tabId, { active: true });
        await chrome.windows.update(row.windowId ?? here?.windowId ?? 0, { focused: true });
        if (here?.id !== undefined) await chrome.tabs.remove(here.id); // this blank new tab has done its job
      })();
      return;
    }
    if (target.kind === 'search') {
      if (chrome.search) void chrome.search.query({ text: target.text, disposition: inNewTab ? 'NEW_TAB' : 'CURRENT_TAB' });
      else window.location.assign(`https://duckduckgo.com/?q=${encodeURIComponent(target.text)}`);
    } else if (inNewTab) void chrome.tabs.create({ url: target.url });
    else void chrome.tabs.getCurrent().then((here) => (here?.id !== undefined ? chrome.tabs.update(here.id, { url: target.url }) : window.location.assign(target.url)));
    setTyped('');
  };

  const onChange = (next: string, deleting: boolean) => {
    // Typing over the completed (selected) part arrives as the new text without it.
    setTyped(next);
    setCompleting(!deleting);
    setSelected(0);
    setClosed(false);
  };

  const onKey = (event: React.KeyboardEvent<HTMLInputElement>) => {
    const leave = () => {
      event.preventDefault();
      blur();
    };
    if (event.key === 'Enter') {
      event.preventDefault();
      const row = rows[at];
      // The completed host is the first row; with the list closed it is still what Enter means.
      go(row, event.altKey);
    } else if (event.key === 'Escape') {
      if (open) {
        event.preventDefault();
        setClosed(true);
      } else leave();
    } else if (event.key === 'ArrowDown') {
      if (!open) leave();
      else {
        event.preventDefault();
        setSelected(Math.min(rows.length - 1, at + 1));
      }
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (open) setSelected(Math.max(0, at - 1));
    } else if (event.shiftKey && event.key === 'Delete') {
      const row = rows[at];
      if (open && (row?.kind === 'history' || row?.kind === 'top')) {
        event.preventDefault();
        void api()?.history?.deleteUrl({ url: row.url });
        setSources((current) => ({ ...current, history: current.history.filter((item) => item.url !== row.url), top: current.top.filter((item) => item.url !== row.url) }));
      }
    } else if (inline && (event.key === 'ArrowRight' || event.key === 'End' || event.key === 'Tab')) {
      // Accepts the completion; the typed text becomes the whole of it.
      if (event.key === 'Tab') event.preventDefault();
      setTyped(value);
      setCompleting(false);
    }
  };

  return {
    inputRef,
    value,
    typedLength: typed.length,
    rows,
    selected: at,
    open,
    focused,
    legend: focused ? (typed ? legendFor(open, rows[at]) : LEGEND_IDLE) : [],
    focus,
    autofocus,
    blur,
    setFocused,
    onChange,
    onKey,
    go,
    choose: setSelected,
  };
}
