/**
 * Assistir mais tarde: at most 6 videos. A few of YouTube's Watch Later
 * (picked by watchLater.ts) and, on top with a border of their own, the
 * newest video of each followed channel (config `canais`, read by the
 * service from the channel's public feed), each one in place of a common
 * video. R removes from Watch Later, or dismisses a followed video for
 * good; A skips it for this view (the same key that postpones a mission).
 * U is as quick as F5: it shows the next view of the list already here at
 * once and reads YouTube in the background, swapping the new list in when it
 * arrives (reading 1000+ videos takes a while; nobody waits for it).
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { makeRoomForFollowed, MAX_VIDEOS, pickVideos, type Video } from './watchLater.ts';
import { dismissFollowed, fetchWatchLater, refreshWatchLater, removeVideo } from './flowBrave.ts';
import { WatchLaterColumn } from './components/WatchLaterColumn.tsx';
import type { HomeCommand, Legend, SectionModel } from './sections.ts';

const LEGEND: Legend = [
  [['↑', '↓'], 'escolher'],
  [['Enter'], 'assistir'],
  [['R'], 'remover'],
  [['A'], 'pular'],
  [['U'], 'atualizar'],
];

interface VideosOptions {
  enabled: boolean;
  today: string;
  turn: number;
  onNotice: (text: string | undefined) => void;
}

export function useVideos({ enabled, today, turn, onNotice }: VideosOptions) {
  const [videos, setVideos] = useState<Video[] | 'loading' | { error: string }>('loading');
  const [followed, setFollowed] = useState<Video[]>([]);
  /** The last refresh failed but older videos are still shown: say why, discreetly. */
  const [warning, setWarning] = useState<string>();
  const [shown, setShown] = useState<string[]>([]);
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  const [selected, setSelected] = useState(0);
  /** The background read of U is under way: said discreetly in the column's heading. */
  const [updating, setUpdating] = useState(false);
  /** The view the column is on: this tab's turn, plus one for each U (the next window of the list). */
  const viewTurn = useRef(turn);

  const load = useCallback(async () => {
    // The service fetches the list from YouTube in the background when its
    // cache is stale; poll until it's done (a 1000+ list takes a while). The
    // service gives up after 2 minutes, so this outlasts it and always ends
    // in videos or a message, never an endless "loading".
    for (let attempt = 0; attempt < 50; attempt++) {
      const result = await fetchWatchLater();
      if (result === undefined) return setVideos({ error: 'Serviço flow-brave fora do ar.' });
      setFollowed(result.followed);
      if (result.videos.length > 0 || !result.refreshing) {
        if (result.videos.length === 0 && result.error && result.followed.length === 0) return setVideos({ error: result.error });
        setWarning(result.error);
        setVideos(result.videos);
        setSkipped(new Set());
        setShown(makeRoomForFollowed(pickVideos(result.videos, today, turn), result.followed.length).map((video) => video.id));
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
    setVideos({ error: 'O YouTube não respondeu a tempo.' });
  }, [today, turn]);

  useEffect(() => {
    if (enabled) void load();
  }, [enabled, load]);

  const list = Array.isArray(videos) ? videos : [];
  const latest = useRef({ list, followedCount: followed.length });
  latest.current = { list, followedCount: followed.length };
  const byId = new Map([...list, ...followed].map((video) => [video.id, video]));
  const visibleFollowed = followed.filter((video) => !skipped.has(video.id)).slice(0, MAX_VIDEOS);
  const display = [...visibleFollowed.map((video) => video.id), ...shown];

  const finish = (id: string, removed: boolean) => {
    const nowSkipped = new Set(skipped).add(id);
    setSkipped(nowSkipped);
    const isFollowed = followed.some((video) => video.id === id);
    if (isFollowed) {
      if (removed) setFollowed(followed.filter((video) => video.id !== id));
    } else {
      const remaining = removed ? list.filter((video) => video.id !== id) : list;
      if (removed) setVideos(remaining);
      const rest = shown.filter((other) => other !== id);
      const followedLeft = followed.filter((video) => !nowSkipped.has(video.id)).length;
      const next = makeRoomForFollowed(pickVideos(remaining.filter((video) => !nowSkipped.has(video.id)), today, turn), followedLeft);
      setShown(rest.length > 0 ? rest : next.map((video) => video.id));
    }
    setSelected((current) => Math.min(current, Math.max(0, display.length - 2)));
  };

  const open = (id: string) => {
    const video = byId.get(id);
    if (video) window.location.assign(video.url);
  };

  const remove = (id: string) => {
    const video = byId.get(id);
    if (video === undefined) return;
    finish(id, true);
    const request = video.followed ? dismissFollowed(id) : removeVideo(id);
    void request.then((result) => {
      if (!result.ok) onNotice(`Não consegui remover "${video.title}": ${result.warnings.join(' ')}`);
    });
  };

  const refresh = () => {
    const known = latest.current;
    if (known.list.length === 0) {
      // Nothing to show yet (first read, or it failed): U is a retry, with the loading message.
      setVideos('loading');
      void refreshWatchLater().then(() => load());
      return;
    }
    // At once, like F5: the next view of the list already here.
    viewTurn.current += 1;
    setSkipped(new Set());
    setShown(makeRoomForFollowed(pickVideos(known.list, today, viewTurn.current), known.followedCount).map((video) => video.id));
    setSelected(0);
    // In the background: ask the service for a new read and, when it is done, swap the new list in.
    if (updating) return;
    setUpdating(true);
    void (async () => {
      await refreshWatchLater();
      for (let attempt = 0; attempt < 80; attempt++) {
        const result = await fetchWatchLater();
        if (result === undefined) break;
        if (!result.refreshing) {
          const old = latest.current;
          const sameList = result.videos.length === old.list.length && result.videos.every((video) => old.list.some((other) => other.id === video.id));
          setFollowed(result.followed);
          setWarning(result.error);
          // A failed read keeps what is on screen; a new list (or new followed videos) is picked again for the view.
          if (result.videos.length > 0 && (!sameList || result.followed.length !== old.followedCount)) {
            setVideos(result.videos);
            setSkipped(new Set());
            setShown(makeRoomForFollowed(pickVideos(result.videos, today, viewTurn.current), result.followed.length).map((video) => video.id));
          }
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
      setUpdating(false);
    })();
  };

  const command = (cmd: HomeCommand): boolean => {
    if (cmd === 'refresh') return refresh(), true;
    const id = display[selected];
    if (id === undefined) return false;
    if (cmd === 'open') open(id);
    else if (cmd === 'remove') remove(id);
    else if (cmd === 'postpone') finish(id, false);
    else return false;
    return true;
  };

  const items = display.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []));
  const first = items[0];
  const model: SectionModel = {
    id: 'youtube',
    label: 'ASSISTIR MAIS TARDE',
    count: items.length,
    selected,
    select: setSelected,
    render: (active) => (
      <WatchLaterColumn
        view={
          videos === 'loading' && items.length === 0
            ? { kind: 'loading' }
            : !Array.isArray(videos) && videos !== 'loading' && items.length === 0
              ? { kind: 'unavailable', reason: videos.error }
              : { kind: 'videos', videos: items, updating, ...(warning ? { warning } : {}) }
        }
        selected={active ? selected : -1}
        onSelect={setSelected}
        onOpen={open}
        onRemove={remove}
        onRefresh={refresh}
      />
    ),
    summary: first ? (
      <>
        <span className="summary__title">{first.title}</span>
        <span className="summary__meta">{first.followed ? `● seguido · ${first.channel}` : first.channel}</span>
      </>
    ) : (
      <span className="summary__meta">{videos === 'loading' ? 'lendo o YouTube…' : 'nada para ver agora'}</span>
    ),
    command,
    legend: LEGEND,
  };
  return model;
}
