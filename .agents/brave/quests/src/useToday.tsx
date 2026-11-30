/**
 * Hoje: the day in one column, ordered by time. The routine blocks
 * (Prática/Rotinas.md) and the agenda (tasks of Projetos with ⏳/📅 today,
 * overdue ones too) side by side; an agenda task with no time written in its
 * text sits at "now", where it's due. No week strip, no capacity: just what
 * is on today.
 */

import { useCallback, useEffect, useState } from 'react';
import { completeAgendaItem, fetchAgenda, type AgendaItem } from './flowBrave.ts';
import { getActiveVariant } from './blockVariant.ts';
import { isBlockActiveNow } from './rulesEngine.ts';
import type { Block, Quest } from './types.ts';
import { TodayColumn, type TodayRow } from './components/TodayColumn.tsx';
import type { HomeCommand, Legend, SectionModel } from './sections.ts';

const hhmm = (date: Date) => `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;

/** Blocks and agenda in one list, by time; untimed tasks at `now` (overdue ones first). */
export function todayRows(blocks: readonly Block[], questsById: ReadonlyMap<string, Quest>, agenda: readonly AgendaItem[], now: Date): TodayRow[] {
  const current = hhmm(now);
  const rows: (TodayRow & { key: string })[] = [
    ...blocks.map((block): TodayRow & { key: string } => {
      const quests = getActiveVariant(block)
        .questIds.map((id) => questsById.get(id))
        .filter((quest): quest is Quest => quest !== undefined && quest.status !== 'waiting');
      return {
        kind: 'block',
        key: block.scheduledStart,
        id: block.id,
        time: block.scheduledStart,
        title: block.label,
        done: quests.filter((quest) => quest.status === 'done').length,
        total: quests.length,
        now: isBlockActiveNow(block.scheduledStart, now),
      };
    }),
    ...agenda.map((item): TodayRow & { key: string } => ({
      kind: 'task',
      key: item.time ?? `${current}~${item.overdue ? 0 : 1}`,
      id: item.id,
      title: item.title,
      overdue: item.overdue,
      due: item.due,
      ...(item.time ? { time: item.time } : {}),
      ...(item.category ? { category: item.category } : {}),
      ...(item.group ? { group: item.group } : {}),
    })),
  ];
  return rows.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)).map(({ key: _key, ...row }) => row);
}

const LEGEND: Legend = [
  [['↑', '↓'], 'escolher'],
  [['Enter'], 'abrir'],
  [['C'], 'concluir'],
  [['V'], 'variante'],
];

interface TodayOptions {
  enabled: boolean;
  blocks: readonly Block[];
  questsById: ReadonlyMap<string, Quest>;
  /** The routine note is missing: say how to start one. */
  routineMissing: boolean;
  onStartBlock: (blockId: string) => void;
  onVariant: (blockId: string) => void;
  /** An agenda task that is a Brave group: Enter focuses it. */
  onOpenGroup: (groupId: string, title: string) => void;
  onNotice: (text: string | undefined) => void;
}

export function useToday(options: TodayOptions) {
  const { enabled, blocks, questsById, onNotice } = options;
  const [agenda, setAgenda] = useState<AgendaItem[] | undefined | 'loading'>('loading');
  const [selected, setSelected] = useState(0);
  const [now, setNow] = useState(() => new Date());

  const reload = useCallback(() => {
    void fetchAgenda().then(setAgenda);
  }, []);
  useEffect(() => {
    if (enabled) reload();
  }, [enabled, reload]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const rows = todayRows(blocks, questsById, Array.isArray(agenda) ? agenda : [], now);
  const row = rows[Math.min(selected, rows.length - 1)];

  const complete = (id: string) => {
    if (!Array.isArray(agenda)) return;
    const item = agenda.find((other) => other.id === id);
    if (item === undefined) return;
    setAgenda(agenda.filter((other) => other.id !== id));
    void completeAgendaItem(id).then((result) => {
      if (!result.ok) onNotice(`Não consegui concluir "${item.title}": ${result.warnings.join(' ')}`);
    });
  };

  const command = (cmd: HomeCommand): boolean => {
    if (row === undefined) return false;
    if (row.kind === 'block') {
      if (cmd === 'open') options.onStartBlock(row.id);
      else if (cmd === 'variant') options.onVariant(row.id);
      else return false;
      return true;
    }
    if (cmd === 'toggle') complete(row.id);
    else if (cmd === 'open' && row.group) options.onOpenGroup(row.group, row.title);
    else return false;
    return true;
  };

  const current = hhmm(now);
  const next = rows.find((candidate) => (candidate.kind === 'block' ? candidate.now || candidate.time >= current : true));
  const model: SectionModel = {
    id: 'hoje',
    label: 'HOJE',
    count: rows.length,
    selected,
    select: setSelected,
    render: (active) => (
      <TodayColumn
        rows={rows}
        loading={agenda === 'loading' && blocks.length === 0}
        unavailable={agenda === undefined}
        hint={options.routineMissing ? 'Crie Prática/Rotinas.md para ver a rotina aqui.' : undefined}
        selected={active ? selected : -1}
        onSelect={setSelected}
        onOpen={(index) => {
          setSelected(index);
          const target = rows[index];
          if (target?.kind === 'block') options.onStartBlock(target.id);
          else if (target?.group) options.onOpenGroup(target.group, target.title);
        }}
        onComplete={complete}
      />
    ),
    summary: next ? (
      <>
        <span className="summary__title">
          {next.time && <span className="summary__time">{next.time}</span>} {next.kind === 'block' ? `Rotina · ${next.title}` : next.title}
        </span>
        <span className="summary__meta">{rows.length === 1 ? '1 item hoje' : `${rows.length} itens hoje`}</span>
      </>
    ) : (
      <span className="summary__meta">nada mais hoje</span>
    ),
    command,
    legend: row?.kind === 'task' ? LEGEND.filter(([keys]) => keys[0] !== 'V' && (row.group || keys[0] !== 'Enter')) : LEGEND.filter(([keys]) => keys[0] !== 'C'),
  };
  return { model, reload } as const;
}
