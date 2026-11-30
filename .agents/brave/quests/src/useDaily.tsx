/**
 * Do dia: the day's reads as one group (Wikipedia's featured article,
 * LeetCode's daily challenge and, when feeds are configured, a newsletter).
 * One is expanded and the others collapsed; each new tab expands the next,
 * in a fixed order, so the three take turns without being asked. The
 * service fetches each once a day (fontes/dodia.mjs).
 */

import { useCallback, useEffect, useState } from 'react';
import { fetchDaily, isInsideExtension, refreshDaily, type DailyRead } from './flowBrave.ts';
import { takeDailyTurn } from './storage.ts';
import { DailyColumn } from './components/DailyColumn.tsx';
import type { HomeCommand, Legend, SectionModel } from './sections.ts';

const LEGEND: Legend = [
  [['↑', '↓'], 'escolher'],
  [['Enter'], 'abrir'],
  [['U'], 'atualizar'],
];

export function useDaily(enabled: boolean) {
  const [reads, setReads] = useState<DailyRead[] | undefined | 'loading'>('loading');
  const [errors, setErrors] = useState<string[]>([]);
  const [turn] = useState(() => (isInsideExtension() ? takeDailyTurn() : 0));
  const [selected, setSelected] = useState<number>();

  const load = useCallback(() => {
    void fetchDaily().then((result) => {
      setReads(result?.reads);
      setErrors(result?.errors ?? []);
    });
  }, []);
  useEffect(() => {
    if (enabled) load();
  }, [enabled, load]);

  const list = Array.isArray(reads) ? reads : [];
  /** This tab's turn picks the expanded one until the user moves. */
  const index = list.length === 0 ? 0 : Math.min(selected ?? turn % list.length, list.length - 1);
  const read = list[index];

  const command = (cmd: HomeCommand): boolean => {
    if (cmd === 'refresh') {
      setReads('loading');
      void refreshDaily().then(load);
      return true;
    }
    if (cmd === 'open' && read?.url) {
      window.location.assign(read.url);
      return true;
    }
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
        onOpen={(i) => {
          const target = list[i];
          if (target?.url) window.location.assign(target.url);
        }}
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
    legend: LEGEND,
  };
  return model;
}
