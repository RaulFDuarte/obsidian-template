/**
 * State and commands of the Brave new tab (inside the flow-brave extension):
 * backlog column, watch-later column and the focus session. App.tsx only
 * composes screens; the rules live in backlog.ts / watchLater.ts and the
 * I/O in flowBrave.ts. A section turned off in the config is never fetched
 * and its column is left out of the keyboard.
 *
 * Cards and videos are picked once per view and then only removed as the
 * user acts on them — re-picking after every action would shift the
 * rotation window and reshuffle things under the cursor. A column refills
 * when its shown set runs out.
 *
 * Priority comes only from the comparison box: the user pulls cards into it
 * (Shift+↑/↓ or drag), orders them, and confirms. Nothing is recorded before
 * the confirmation; then every pair of the box becomes an Elo match, the
 * cards show how they moved for a moment, and leave today's screen.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  isHighPriority,
  localDate,
  nextPostpone,
  orderMatches,
  pickBacklogCards,
  rankMatches,
  type BacklogItem,
} from './backlog.ts';
import { pickVideos, type Video } from './watchLater.ts';
import {
  addNote,
  endFocus,
  fetchBacklog,
  fetchConfig,
  fetchFocus,
  fetchWatchLater,
  goToGroup,
  isInsideExtension,
  openItem,
  postponeItem,
  refreshWatchLater,
  removeVideo,
  savePriorities,
  type Config,
  type Focus,
  type SectionId,
} from './flowBrave.ts';
import { loadRankedToday, saveRankedToday, takeBacklogTurn } from './storage.ts';
import type { Column, HomeCommand } from './components/Home.tsx';

/** How long the confirmed box stays up showing each card's change. */
const CONFIRM_FEEDBACK_MS = 1500;
const CARDS_SHOWN = 7;

const move = <T,>(list: readonly T[], from: number, to: number): T[] => {
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item!);
  return next;
};

/** The routine block shown above the columns, as far as the keyboard cares:
 * how many quests it lists and what C/Space and Enter do on them. */
export interface BlockNav {
  count: number;
  toggle: (index: number) => void;
  start: () => void;
}

/** The page's config, read once per view: 'loading' until the service answers,
 * undefined when it can't be reached (or outside the extension). */
export function useConfig(): Config | undefined | 'loading' {
  const [config, setConfig] = useState<Config | undefined | 'loading'>(isInsideExtension() ? 'loading' : undefined);
  useEffect(() => {
    if (isInsideExtension()) void fetchConfig().then(setConfig);
  }, []);
  return config;
}

const ALL_SECTIONS: readonly SectionId[] = ['rotina', 'backlog', 'youtube'];

/** Active sections of a config: none while it loads; all of them when the
 * service can't be reached, so each column says so instead of vanishing. */
export const activeSections = (config: Config | undefined | 'loading'): ReadonlySet<SectionId> =>
  new Set(
    config === 'loading' ? [] : config === undefined ? ALL_SECTIONS : config.sections.filter((section) => section.active).map((section) => section.id)
  );

export function useHome(sections: ReadonlySet<SectionId>, configReady: boolean, blockNav?: BlockNav) {
  const [today] = useState(() => localDate(new Date()));
  const [turn] = useState(() => (isInsideExtension() ? takeBacklogTurn(today) : 0));

  const backlogOn = sections.has('backlog');
  const videosOn = sections.has('youtube');
  const [items, setItems] = useState<BacklogItem[] | undefined | 'loading'>('loading');
  const itemsRef = useRef<BacklogItem[]>([]);
  itemsRef.current = Array.isArray(items) ? items : [];
  /** Cards on screen, in the app's order (the box ones included). */
  const [order, setOrder] = useState<string[]>([]);
  /** The comparison box: a subset of `order`, in the user's order. */
  const [box, setBox] = useState<string[]>([]);
  /** After a confirmation: each box card's rating change, shown briefly. */
  const [confirmed, setConfirmed] = useState<ReadonlyMap<string, number>>();
  const [handled, setHandled] = useState<ReadonlySet<string>>(new Set());
  const [rankedToday] = useState(() => loadRankedToday(today));

  const [videos, setVideos] = useState<Video[] | 'loading' | { error: string }>('loading');
  /** The last refresh failed but older videos are still shown: say why, discreetly. */
  const [videosWarning, setVideosWarning] = useState<string>();
  const [shownVideos, setShownVideos] = useState<string[]>([]);
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());

  // Columns in screen order, only the sections that are on.
  const columns: Column[] = [...(backlogOn ? (['backlog'] as const) : []), ...(videosOn ? (['videos'] as const) : [])];
  const [column, setColumn] = useState<Column>('backlog');
  const [selected, setSelected] = useState<Record<Column, number>>({ block: 0, backlog: 0, videos: 0 });
  // The block comes and goes with the clock: without it, its area falls back to the backlog.
  const area: Column =
    column === 'block' && blockNav?.count ? 'block' : columns.includes(column) ? column : (columns[0] ?? (blockNav?.count ? 'block' : 'backlog'));
  const [notesOpen, setNotesOpen] = useState(false);
  const [notice, setNotice] = useState<string>();

  const [focus, setFocus] = useState<Focus | undefined | 'loading'>(isInsideExtension() ? 'loading' : undefined);
  const [focusNotice, setFocusNotice] = useState<string>();

  // --- loading -------------------------------------------------------------

  useEffect(() => {
    if (!isInsideExtension()) return;
    void fetchFocus().then((current) => setFocus(current ?? undefined));
  }, []);

  useEffect(() => {
    if (!configReady || !backlogOn) return;
    void fetchBacklog().then((fetched) => {
      setItems(fetched);
      if (fetched === undefined) return;
      const fresh = fetched.filter((item) => !rankedToday.has(item.id));
      setOrder(pickBacklogCards(fresh, today, turn, new Date(), CARDS_SHOWN).map((item) => item.id));
    });
  }, [configReady, backlogOn, today, turn, rankedToday]);

  const loadVideos = useCallback(async () => {
    // The service fetches the list from YouTube in the background when its
    // cache is stale; poll until it's done (a 1000+ list takes a while). The
    // service gives up after 2 minutes, so this outlasts it and always ends
    // in videos or a message — never an endless "loading".
    for (let attempt = 0; attempt < 50; attempt++) {
      const result = await fetchWatchLater();
      if (result === undefined) return setVideos({ error: 'Serviço flow-brave fora do ar.' });
      if (result.videos.length > 0 || !result.refreshing) {
        if (result.videos.length === 0 && result.error) return setVideos({ error: result.error });
        setVideosWarning(result.error);
        setVideos(result.videos);
        setSkipped(new Set());
        setShownVideos(pickVideos(result.videos, today, turn).map((video) => video.id));
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
    setVideos({ error: 'O YouTube não respondeu a tempo.' });
  }, [today, turn]);

  useEffect(() => {
    if (configReady && videosOn) void loadVideos();
  }, [configReady, videosOn, loadVideos]);

  // A focus can end elsewhere (popup, another tab, the group closed by hand).
  const inFocus = focus !== undefined && focus !== 'loading';
  useEffect(() => {
    if (!inFocus) return;
    const timer = window.setInterval(() => {
      void fetchFocus().then((current) => {
        if (current !== null) setFocus(current);
      });
    }, 5000);
    return () => window.clearInterval(timer);
  }, [inFocus]);

  // --- backlog actions -----------------------------------------------------

  const list = itemsRef.current;
  const byId = new Map(list.map((item) => [item.id, item]));

  /** `kept` plus fresh cards up to a full view, never one already dealt
   * with in this view or compared today. */
  const topUp = (kept: string[], updated: readonly BacklogItem[], nowHandled: ReadonlySet<string>) => {
    if (kept.length >= CARDS_SHOWN) return kept;
    const fresh = updated.filter((item) => !nowHandled.has(item.id) && !rankedToday.has(item.id) && !kept.includes(item.id));
    return [...kept, ...pickBacklogCards(fresh, today, turn, new Date(), CARDS_SHOWN - kept.length).map((item) => item.id)];
  };

  /** Drops a card from this view, refilling from what's left when the view empties. */
  const finishCard = (id: string, updated: BacklogItem[]) => {
    const nowHandled = new Set(handled).add(id);
    setHandled(nowHandled);
    setItems(updated);
    const rest = order.filter((shown) => shown !== id);
    const next = rest.length > 0 ? rest : topUp([], updated, nowHandled);
    setOrder(next);
    setBox((current) => current.filter((boxed) => boxed !== id));
    setSelected((current) => ({ ...current, backlog: Math.min(current.backlog, Math.max(0, next.length - 1)) }));
    setNotesOpen(false);
  };

  // --- comparison box ------------------------------------------------------

  /** What the column shows, top to bottom: the box, then the other cards. */
  const display = [...box, ...order.filter((id) => !box.includes(id))];
  const inBox = area === 'backlog' && selected.backlog < box.length && confirmed === undefined;
  const selectCard = (id: string, nextDisplay: string[]) =>
    setSelected((current) => ({ ...current, backlog: Math.max(0, nextDisplay.indexOf(id)) }));
  const displayOf = (nextBox: string[]) => [...nextBox, ...order.filter((id) => !nextBox.includes(id))];

  const boxAdd = (id: string, at = box.length) => {
    if (confirmed !== undefined || !order.includes(id)) return;
    const nextBox = box.filter((boxed) => boxed !== id);
    nextBox.splice(Math.min(at, nextBox.length), 0, id);
    setBox(nextBox);
    setNotice(undefined); // the "need 2 cards" hint is answered
    setColumn('backlog');
    selectCard(id, displayOf(nextBox));
  };

  const boxMove = (from: number, to: number) => {
    if (confirmed !== undefined || from === to || to < 0 || to >= box.length) return;
    const nextBox = move(box, from, to);
    setBox(nextBox);
    selectCard(nextBox[to]!, displayOf(nextBox));
  };

  const boxRemove = (id: string) => {
    if (confirmed !== undefined) return;
    const nextBox = box.filter((boxed) => boxed !== id);
    setBox(nextBox);
    selectCard(id, displayOf(nextBox));
  };

  const confirmBox = () => {
    if (confirmed !== undefined) return;
    if (box.length < 2) {
      setNotice('Leve pelo menos 2 cards ao box para comparar (Shift+↓ em outro card).');
      return;
    }
    setNotice(undefined);
    const before = new Map(list.map((item) => [item.id, item.priority]));
    const ratings = rankMatches(before, orderMatches(box));
    const updated = list.map((item) => ({ ...item, priority: ratings.get(item.id) ?? item.priority }));
    setItems(updated);
    setConfirmed(new Map(box.map((id) => [id, ratings.get(id)! - before.get(id)!])));
    void savePriorities(ratings).then((result) => {
      if (!result.ok) setNotice(`Não consegui salvar a prioridade: ${result.warnings.join(' ')}`);
    });
    const compared = box;
    window.setTimeout(() => {
      // The compared cards leave today's screen; fresh ones take their place.
      for (const id of compared) rankedToday.add(id);
      saveRankedToday(today, rankedToday);
      const next = topUp(order.filter((id) => !compared.includes(id)), updated, handled);
      setOrder(next);
      setBox([]);
      setConfirmed(undefined);
      setSelected((current) => ({ ...current, backlog: 0 }));
    }, CONFIRM_FEEDBACK_MS);
  };

  const postpone = (id: string) => {
    const item = byId.get(id);
    if (item === undefined) return;
    const next = nextPostpone(item, today, isHighPriority(item, list));
    finishCard(id, list.map((other) => (other.id === id ? { ...other, ...next } : other)));
    void postponeItem(id, next.reviewOn, next.postponeCount).then((result) => {
      if (!result.ok) setNotice(`Não consegui adiar "${item.title}": ${result.warnings.join(' ')}`);
    });
  };

  const open = (id: string) => {
    const item = byId.get(id);
    if (item === undefined) return;
    setFocus({ id, title: item.title, startedAt: new Date().toISOString() });
    setFocusNotice(undefined);
    finishCard(id, list.map((other) => (other.id === id ? { ...other, lastTouchedAt: new Date().toISOString(), postponeCount: 0 } : other)));
    void openItem(id).then((result) => setFocusNotice(result.warnings.join(' ') || undefined));
  };

  // --- watch-later actions -------------------------------------------------

  const videoList = Array.isArray(videos) ? videos : [];
  const videoById = new Map(videoList.map((video) => [video.id, video]));

  const finishVideo = (id: string, removed: boolean) => {
    const nowSkipped = new Set(skipped).add(id);
    setSkipped(nowSkipped);
    const remaining = removed ? videoList.filter((video) => video.id !== id) : videoList;
    if (removed) setVideos(remaining);
    const rest = shownVideos.filter((shown) => shown !== id);
    const next =
      rest.length > 0
        ? rest
        : pickVideos(
            remaining.filter((video) => !nowSkipped.has(video.id)),
            today,
            turn
          ).map((video) => video.id);
    setShownVideos(next);
    setSelected((current) => ({ ...current, videos: Math.min(current.videos, Math.max(0, next.length - 1)) }));
  };

  const openVideo = (id: string) => {
    const video = videoById.get(id);
    if (video) window.location.assign(video.url);
  };

  const remove = (id: string) => {
    const video = videoById.get(id);
    if (video === undefined) return;
    finishVideo(id, true);
    void removeVideo(id).then((result) => {
      if (!result.ok) setNotice(`Não consegui remover "${video.title}" do YouTube: ${result.warnings.join(' ')}`);
    });
  };

  const refresh = () => {
    setVideos('loading');
    void refreshWatchLater().then(() => loadVideos());
  };

  // --- keyboard ------------------------------------------------------------

  const counts: Record<Column, number> = { block: blockNav?.count ?? 0, backlog: display.length, videos: shownVideos.length };
  const current = (target: Column) => (target === 'backlog' ? display : shownVideos)[selected[target]];
  const goTo = (target: Column, index: number) => {
    setColumn(target);
    setSelected((value) => ({ ...value, [target]: index }));
    setNotesOpen(false);
  };

  const command = (cmd: HomeCommand) => {
    const count = counts[area];
    const index = selected[area];
    const step = (delta: number) =>
      count > 0 && setSelected((value) => ({ ...value, [area]: (value[area] + delta + count) % count }));
    if (cmd === 'left' || cmd === 'right') {
      const at = Math.max(0, columns.indexOf(area));
      const next = columns[Math.min(columns.length - 1, Math.max(0, at + (cmd === 'left' ? -1 : 1)))];
      if (next) setColumn(next);
      setNotesOpen(false);
      return;
    }
    if (cmd === 'refresh') return videosOn && refresh(); // from anywhere: it's how a failed YouTube read is retried
    // The block sits above the backlog: ↑/↓ cross between them as one vertical list.
    if (area === 'block') {
      if (cmd === 'up') return index > 0 && step(-1);
      if (cmd === 'down') return index < count - 1 ? step(1) : columns[0] && goTo(columns[0], 0);
      if (cmd === 'toggle') return blockNav?.toggle(index);
      if (cmd === 'open') return blockNav?.start();
      return;
    }
    if (cmd === 'up' && area === columns[0] && index === 0 && counts.block > 0) return goTo('block', counts.block - 1);
    if (cmd === 'up') return step(-1);
    if (cmd === 'down') return step(1);
    const id = current(area);
    if (id === undefined) return;
    if (area === 'backlog') {
      if (cmd === 'move-up' || cmd === 'move-down') {
        if (inBox) boxMove(index, index + (cmd === 'move-up' ? -1 : 1));
        else boxAdd(id);
      } else if (cmd === 'unbox') {
        if (inBox) boxRemove(id);
      } else if (cmd === 'open') {
        if (inBox) confirmBox();
        else if (index >= box.length) open(id);
      }
      else if (cmd === 'postpone') postpone(id);
      else if (cmd === 'notes') setNotesOpen((value) => !value);
    } else {
      if (cmd === 'open') openVideo(id);
      else if (cmd === 'remove') remove(id);
      else if (cmd === 'skip') finishVideo(id, false);
    }
  };

  // --- focus ---------------------------------------------------------------

  const focusItem = inFocus ? byId.get(focus.id) : undefined;
  const focusActions = {
    onEnd: () => {
      setFocus(undefined);
      void endFocus().then((result) => {
        if (result.warnings.length) setNotice(result.warnings.join(' '));
      });
    },
    onPostpone: () => {
      if (!inFocus) return;
      const high = focusItem !== undefined && isHighPriority(focusItem, list);
      const next = nextPostpone({ postponeCount: 0 }, localDate(new Date()), high);
      const id = focus.id;
      setFocus(undefined);
      void postponeItem(id, next.reviewOn, next.postponeCount).then(() => endFocus());
    },
    onGoToGroup: () => {
      if (!inFocus) return;
      setFocusNotice(undefined);
      void goToGroup(focus.id).then((result) => setFocusNotice(result.warnings.join(' ') || undefined));
    },
    onAddNote: async (text: string) => {
      if (!inFocus) return false;
      const result = await addNote(focus.id, text);
      return result.ok;
    },
  };

  return {
    focus,
    focusItem,
    focusNotice,
    focusActions,
    home: {
      column: area,
      blockSelected: area === 'block' ? selected.block : -1,
      notesOpen,
      notice,
      /** 'off': the section is turned off in the config. */
      items: !backlogOn ? 'off' : Array.isArray(items) ? 'ready' : items === 'loading' ? 'loading' : 'unavailable',
      box: box.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : [])),
      cards: display.slice(box.length).flatMap((id) => (byId.has(id) ? [byId.get(id)!] : [])),
      /** Every backlog item (for "#n de N"), with ratings already updated. */
      all: list,
      confirmed,
      inBox,
      backlogSelected: selected.backlog,
      videos: !videosOn ? 'off' : Array.isArray(videos) ? shownVideos.flatMap((id) => (videoById.has(id) ? [videoById.get(id)!] : [])) : videos,
      videoSelected: selected.videos,
      videosWarning,
      command,
      select: (target: Column, index: number) => {
        setColumn(target);
        setSelected((value) => ({ ...value, [target]: index }));
      },
      open,
      postpone,
      boxAdd,
      boxMove,
      boxRemove,
      confirmBox,
      openVideo,
      remove,
      refresh,
    },
  } as const;
}
