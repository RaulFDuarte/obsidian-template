/**
 * Missões: one list with the Brave tab groups and the undated tasks of
 * Projetos (the service merges them, fontes/missoes.mjs). The rules live in
 * backlog.ts; this hook is the state of one view and what its keys do.
 *
 * Cards are picked once per view and then only removed as the user acts on
 * them: re-picking after every action would shift the rotation window and
 * reshuffle things under the cursor. The column refills when it runs out.
 *
 * Priority comes only from the comparison box: the user pulls cards into it
 * (Shift+↑/↓ or drag), orders them, and confirms. Nothing is recorded before
 * the confirmation; then every pair of the box becomes an Elo match, the
 * cards show how they moved for a moment, and leave today's screen.
 *
 * D opens a day picker (today and the next 6 days) that writes ⏳ in
 * Projetos: the mission leaves this list and shows up in Hoje on that day.
 * How much fits in a day is never shown here: capacity is variable and
 * hidden by design.
 */

import { useEffect, useRef, useState } from 'react';
import {
  isHighPriority,
  localDate,
  nextPostpone,
  orderMatches,
  parkedLabel,
  pickBacklogCards,
  priorityRanks,
  PRIORITY_DEFAULT,
  rankMatches,
  asQuest,
  type BacklogItem,
} from './backlog.ts';
import { neglectMotivation } from './rulesEngine.ts';
import { fetchBacklog, postponeItem, savePriorities, scheduleItem } from './flowBrave.ts';
import { loadRankedToday, saveRankedToday } from './storage.ts';
import { Backlog, type BacklogCard, type DayChoice } from './components/Backlog.tsx';
import type { HomeCommand, Legend, SectionModel } from './sections.ts';

/** How long the confirmed box stays up showing each card's change. */
const CONFIRM_FEEDBACK_MS = 1500;
const CARDS_SHOWN = 7;
const PICKER_DAYS = 7;

const move = <T,>(list: readonly T[], from: number, to: number): T[] => {
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item!);
  return next;
};

/** Today and the next days, as the picker shows them ("hoje", "amanhã", "qua 2"). */
export function pickerDays(today: string, count = PICKER_DAYS): DayChoice[] {
  const [year, month, day] = today.split('-').map(Number);
  return Array.from({ length: count }, (_, offset) => {
    const date = new Date(year!, month! - 1, day! + offset);
    const weekday = date.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
    const label = offset === 0 ? 'hoje' : offset === 1 ? 'amanhã' : `${weekday} ${date.getDate()}`;
    return { date: localDate(date), label };
  });
}

const LEGENDS: Record<'plain' | 'box-open' | 'in-box' | 'picking', Legend> = {
  plain: [
    [['↑', '↓'], 'escolher'],
    [['Enter'], 'abrir'],
    [['Shift', '↑', '↓'], 'comparar'],
    [['A'], 'adiar'],
    [['D'], 'agendar'],
    [['N'], 'notas'],
  ],
  'box-open': [
    [['↑', '↓'], 'escolher'],
    [['Shift', '↑', '↓'], 'levar ao box'],
    [['Enter'], 'abrir'],
    [['A'], 'adiar'],
    [['D'], 'agendar'],
  ],
  'in-box': [
    [['↑', '↓'], 'escolher'],
    [['Shift', '↑', '↓'], 'reordenar'],
    [['Enter'], 'confirmar ordem'],
    [['Esc'], 'tirar do box'],
  ],
  picking: [
    [['←', '→'], 'dia'],
    [['Enter'], 'agendar'],
    [['Esc'], 'cancelar'],
  ],
};

interface MissionsOptions {
  enabled: boolean;
  today: string;
  turn: number;
  /** Enter on a card: the focus starts on it (a task first becomes a group). */
  onOpen: (item: BacklogItem) => void;
  /** A mission got a day: Hoje may have a new item. */
  onScheduled: () => void;
  onNotice: (text: string | undefined) => void;
}

export function useMissions({ enabled, today, turn, onOpen, onScheduled, onNotice }: MissionsOptions) {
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
  const [selected, setSelected] = useState(0);
  const [notesOpen, setNotesOpen] = useState(false);
  /** Day picker open on the selected card: index into pickerDays. */
  const [picking, setPicking] = useState<{ id: string; day: number }>();

  useEffect(() => {
    if (!enabled) return;
    void fetchBacklog().then((fetched) => {
      setItems(fetched);
      if (fetched === undefined) return;
      const fresh = fetched.filter((item) => !rankedToday.has(item.id));
      setOrder(pickBacklogCards(fresh, today, turn, new Date(), CARDS_SHOWN).map((item) => item.id));
    });
  }, [enabled, today, turn, rankedToday]);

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
    setSelected((current) => Math.min(current, Math.max(0, next.length - 1)));
    setNotesOpen(false);
    setPicking(undefined);
  };

  // --- comparison box ------------------------------------------------------

  /** What the column shows, top to bottom: the box, then the other cards. */
  const display = [...box, ...order.filter((id) => !box.includes(id))];
  const inBox = selected < box.length && confirmed === undefined;
  const displayOf = (nextBox: string[]) => [...nextBox, ...order.filter((id) => !nextBox.includes(id))];
  const selectCard = (id: string, nextDisplay: string[]) => setSelected(Math.max(0, nextDisplay.indexOf(id)));

  const boxAdd = (id: string, at = box.length) => {
    if (confirmed !== undefined || !order.includes(id)) return;
    const nextBox = box.filter((boxed) => boxed !== id);
    nextBox.splice(Math.min(at, nextBox.length), 0, id);
    setBox(nextBox);
    onNotice(undefined); // the "need 2 cards" hint is answered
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
    if (box.length < 2) return onNotice('Leve pelo menos 2 cards ao box para comparar (Shift+↓ em outro card).');
    onNotice(undefined);
    const before = new Map(list.map((item) => [item.id, item.priority]));
    const ratings = rankMatches(before, orderMatches(box));
    const updated = list.map((item) => ({ ...item, priority: ratings.get(item.id) ?? item.priority }));
    setItems(updated);
    setConfirmed(new Map(box.map((id) => [id, ratings.get(id)! - before.get(id)!])));
    void savePriorities(ratings).then((result) => {
      if (!result.ok) onNotice(`Não consegui salvar a prioridade: ${result.warnings.join(' ')}`);
    });
    const compared = box;
    window.setTimeout(() => {
      // The compared cards leave today's screen; fresh ones take their place.
      for (const id of compared) rankedToday.add(id);
      saveRankedToday(today, rankedToday);
      setOrder(topUp(order.filter((id) => !compared.includes(id)), updated, handled));
      setBox([]);
      setConfirmed(undefined);
      setSelected(0);
    }, CONFIRM_FEEDBACK_MS);
  };

  // --- card actions --------------------------------------------------------

  const postpone = (id: string) => {
    const item = byId.get(id);
    if (item === undefined) return;
    const next = nextPostpone(item, today, isHighPriority(item, list));
    finishCard(id, list.map((other) => (other.id === id ? { ...other, ...next } : other)));
    void postponeItem(id, next.reviewOn, next.postponeCount).then((result) => {
      if (!result.ok) onNotice(`Não consegui adiar "${item.title}": ${result.warnings.join(' ')}`);
    });
  };

  const open = (id: string) => {
    const item = byId.get(id);
    if (item === undefined) return;
    finishCard(id, list.map((other) => (other.id === id ? { ...other, lastTouchedAt: new Date().toISOString(), postponeCount: 0 } : other)));
    onOpen(item);
  };

  const days = pickerDays(today);
  const schedule = (id: string, day: number) => {
    const item = byId.get(id);
    const choice = days[day];
    if (item === undefined || choice === undefined) return;
    finishCard(id, list.filter((other) => other.id !== id));
    void scheduleItem(id, choice.date).then((result) => {
      if (!result.ok) return onNotice(`Não consegui agendar "${item.title}": ${result.warnings.join(' ')}`);
      onScheduled();
    });
  };

  const command = (cmd: HomeCommand): boolean => {
    const id = display[selected];
    if (picking !== undefined) {
      if (cmd === 'left' || cmd === 'right') {
        setPicking({ ...picking, day: Math.min(PICKER_DAYS - 1, Math.max(0, picking.day + (cmd === 'left' ? -1 : 1))) });
      } else if (cmd === 'open') schedule(picking.id, picking.day);
      else if (cmd === 'back' || cmd === 'schedule') setPicking(undefined);
      return true; // the picker owns the keyboard while open
    }
    if (id === undefined) return false;
    if (cmd === 'move-up' || cmd === 'move-down') {
      if (inBox) boxMove(selected, selected + (cmd === 'move-up' ? -1 : 1));
      else boxAdd(id);
      return true;
    }
    if (cmd === 'back') {
      if (!inBox) return false;
      boxRemove(id);
      return true;
    }
    if (cmd === 'open') {
      if (inBox) confirmBox();
      else open(id);
      return true;
    }
    if (inBox) return false;
    if (cmd === 'postpone') postpone(id);
    else if (cmd === 'schedule') setPicking({ id, day: 0 });
    else if (cmd === 'notes') setNotesOpen((value) => !value);
    else return false;
    return true;
  };

  // --- view ----------------------------------------------------------------

  const now = new Date();
  const ranks = priorityRanks(list);
  const toCard = (item: BacklogItem): BacklogCard => {
    const motivationHint = neglectMotivation(asQuest(item), now);
    const delta = confirmed?.get(item.id);
    // "#n de N" only once the item was ever compared: an unranked list is
    // all ties, and "#1 de 43" on every card would say nothing.
    const ranked = item.priority !== PRIORITY_DEFAULT || delta !== undefined;
    return {
      id: item.id,
      title: item.title,
      task: item.kind === 'task',
      parked: parkedLabel(item.lastTouchedAt, now),
      notes: item.notes,
      ...(item.category ? { category: item.category } : {}),
      ...(item.epic ? { epic: item.epic } : {}),
      ...(motivationHint ? { motivationHint } : {}),
      ...(ranked ? { rank: ranks.get(item.id)! } : {}),
      ...(delta !== undefined ? { delta } : {}),
    };
  };
  const boxCards = box.flatMap((id) => (byId.has(id) ? [toCard(byId.get(id)!)] : []));
  const cards = display.slice(box.length).flatMap((id) => (byId.has(id) ? [toCard(byId.get(id)!)] : []));
  const first = display[0] !== undefined ? byId.get(display[0]) : undefined;
  const mode = picking ? 'picking' : inBox ? 'in-box' : box.length > 0 ? 'box-open' : 'plain';

  const model: SectionModel = {
    id: 'missoes',
    label: 'MISSÕES',
    count: display.length,
    selected,
    select: (index) => {
      setSelected(index);
      setNotesOpen(false);
      setPicking(undefined);
    },
    render: (active) => (
      <Backlog
        view={
          items === 'loading'
            ? { kind: 'loading' }
            : items === undefined
              ? { kind: 'unavailable' }
              : { kind: 'cards', box: boxCards, cards, total: list.length, confirmed: confirmed !== undefined }
        }
        selected={active ? selected : -1}
        notesOpen={notesOpen}
        picker={picking && active ? { days, day: picking.day } : undefined}
        onSelect={(index) => {
          setSelected(index);
          setPicking(undefined);
        }}
        onOpen={open}
        onPostpone={postpone}
        onSchedule={(id) => {
          setSelected(display.indexOf(id));
          setPicking({ id, day: 0 });
        }}
        onPickDay={(day) => picking && schedule(picking.id, day)}
        onBoxAdd={boxAdd}
        onBoxMove={boxMove}
        onBoxRemove={boxRemove}
        onConfirm={confirmBox}
      />
    ),
    summary:
      items === 'loading' ? null : first ? (
        <>
          <span className="summary__title">{first.title}</span>
          <span className="summary__meta">{display.length === 1 ? '1 missão agora' : `${display.length} missões agora`}</span>
        </>
      ) : (
        <span className="summary__meta">{items === undefined ? 'serviço fora do ar' : 'pronto por hoje'}</span>
      ),
    command,
    legend: LEGENDS[mode],
    modal: picking !== undefined,
  };

  return { model, byId, all: list } as const;
}
