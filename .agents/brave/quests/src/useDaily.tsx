/**
 * Do dia: the day's reads. The service fetches every source that is on once
 * a day (fontes/dodia.mjs); this tab shows the fixed ones and `rotation` of
 * the rotating ones, drawn at random (dailyReads.ts). One read is expanded
 * and the others collapsed; each new tab expands the next of the visible
 * ones, and while nobody is looking at the column the expanded one changes by
 * itself every ROTATE_MS (it waits while the column has the focus, by mouse
 * or keyboard, so a summary is never taken from under the reader). C opens
 * the comments (Hacker News).
 */

import { useCallback, useEffect, useState } from 'react';
import { fetchDaily, isInsideExtension, refreshDaily, type DailyRead } from './flowBrave.ts';
import { pickDailyReads } from './dailyReads.ts';
import { takeDailyTurn } from './storage.ts';
import { DailyColumn } from './components/DailyColumn.tsx';
import type { HomeCommand, Legend, SectionModel } from './sections.ts';

/** The expanded read changes by itself this often (20 s: long enough to read a summary). */
export const ROTATE_MS = 20_000;

const LEGEND: Legend = [
  [['↑', '↓'], 'escolher'],
  [['Enter'], 'abrir'],
  [['U'], 'atualizar'],
];
const LEGEND_WITH_COMMENTS: Legend = [...LEGEND.slice(0, 2), [['C'], 'comentários'], ...LEGEND.slice(2)];

interface DailyOptions {
  enabled: boolean;
  /** How many rotating reads show at once (config `dailyRotation`). */
  rotation: number;
  /** Changes when the list of sources does (on, off, deleted): the reads are fetched again. */
  sourcesKey: string;
}

export function useDaily({ enabled, rotation, sourcesKey }: DailyOptions) {
  const [reads, setReads] = useState<DailyRead[] | undefined | 'loading'>('loading');
  const [errors, setErrors] = useState<string[]>([]);
  const [turn] = useState(() => (isInsideExtension() ? takeDailyTurn() : 0));
  /** Which rotating source this tab shows, drawn once per new tab. */
  const [random] = useState(() => Math.random());
  const [selected, setSelected] = useState<number>();
  /** The column has the focus (the layout tells, through `setFocus`): the automatic rotation waits. */
  const [focused, setFocused] = useState(false);

  const load = useCallback(() => {
    void fetchDaily().then((result) => {
      setReads(result?.reads);
      setErrors(result?.errors ?? []);
    });
  }, []);
  useEffect(() => {
    if (enabled) load();
  }, [enabled, load, sourcesKey]);

  const list = pickDailyReads(Array.isArray(reads) ? reads : [], random, rotation);
  /** This tab's turn picks the expanded one until the user moves. */
  const index = list.length === 0 ? 0 : Math.min(selected ?? turn % list.length, list.length - 1);
  const read = list[index];

  // The next read every ROTATE_MS. While the column has the focus there is no timer at all, so the count
  // starts over when the reader lets go: they always get a full 20 s.
  const count = list.length;
  useEffect(() => {
    if (!enabled || focused || count < 2) return;
    const timer = window.setInterval(() => setSelected((current) => ((current ?? turn % count) + 1) % count), ROTATE_MS);
    return () => window.clearInterval(timer);
  }, [enabled, focused, count, turn]);

  const go = (url: string | undefined) => {
    if (!url) return false;
    window.location.assign(url);
    return true;
  };

  const command = (cmd: HomeCommand): boolean => {
    if (cmd === 'refresh') {
      setReads('loading');
      void refreshDaily().then(load);
      return true;
    }
    if (cmd === 'open') return go(read?.url);
    if (cmd === 'toggle') return go(read?.commentsUrl);
    return false;
  };

  const model: SectionModel = {
    id: 'dodia',
    label: 'DO DIA',
    count: list.length,
    selected: index,
    select: setSelected,
    render: (active) => (
      <DailyColumn
        reads={list}
        loading={reads === 'loading'}
        unavailable={reads === undefined}
        errors={errors}
        expanded={index}
        active={active}
        onSelect={setSelected}
        onOpen={(i) => go(list[i]?.url)}
        onComments={(i) => go(list[i]?.commentsUrl)}
      />
    ),
    summary: read ? (
      <>
        <span className="summary__kicker">{read.label}</span>
        <span className="summary__title">{read.title}</span>
      </>
    ) : (
      <span className="summary__meta">{reads === 'loading' ? 'buscando…' : 'nada hoje'}</span>
    ),
    command,
    legend: read?.commentsUrl ? LEGEND_WITH_COMMENTS : LEGEND,
    setFocus: setFocused,
  };
  return model;
}
