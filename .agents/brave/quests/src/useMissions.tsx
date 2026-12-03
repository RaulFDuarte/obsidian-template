/**
 * Tarefas: one list with the Brave tab groups and the undated tasks of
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
 * Shift+→ takes the selected card into Hoje's calendar as a ghost (the
 * calendar owns the rest, calendar.ts): the card stays here, dimmed, until
 * Enter writes the day. How much fits in a day is never shown here:
 * capacity is variable and hidden by design.
 *
 * The TAREFAS heading is selectable: Enter there creates a mission.
 *
 * A group deleted in Brave isn't a card: its task waits as `[/]` and the
 * column asks about it on top, one at a time (C done, Enter reopen now,
 * Space keep as a mission). I opens a card's notes with a field to add one.
 */

import { useEffect, useRef, useState } from 'react';
import {
  agoLabel,
  deletedQueue,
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
import { addNote, completeDeleted, fetchBacklog, keepMission, postponeItem, savePriorities } from './flowBrave.ts';
import { loadRankedToday, saveRankedToday } from './storage.ts';
import { Backlog, type BacklogCard, type CardDetails, type DeletedCard } from './components/Backlog.tsx';
import type { HomeCommand, Legend, SectionModel } from './sections.ts';

/** How long the confirmed box stays up showing each card's change. */
const CONFIRM_FEEDBACK_MS = 1500;
const CARDS_SHOWN = 7;

const move = <T,>(list: readonly T[], from: number, to: number): T[] => {
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item!);
  return next;
};

/** "YYYY-MM-DD HH:mm" local, as the service writes a note's line. */
const noteStamp = (date: Date) => `${localDate(date)} ${date.toTimeString().slice(0, 5)}`;

const LEGENDS: Record<'plain' | 'box-open' | 'in-box' | 'deleted' | 'notes', Legend> = {
  deleted: [
    [['C'], 'concluir'],
    [['Enter'], 'reabrir agora'],
    [['Espaço'], 'manter tarefa'],
  ],
  notes: [
    [['Enter'], 'salvar nota'],
    [['Esc'], 'fechar notas'],
  ],
  plain: [
    [['↑', '↓'], 'escolher'],
    [['Enter'], 'abrir'],
    [['Shift', '↑', '↓'], 'comparar'],
    [['A'], 'adiar'],
    [['Shift', '→'], 'levar ao calendário'],
    [['I'], 'notas'],
  ],
  'box-open': [
    [['↑', '↓'], 'escolher'],
    [['Shift', '↑', '↓'], 'levar ao box'],
    [['Enter'], 'abrir'],
    [['A'], 'adiar'],
    [['Shift', '→'], 'levar ao calendário'],
  ],
  'in-box': [
    [['↑', '↓'], 'escolher'],
    [['Shift', '↑', '↓'], 'reordenar'],
    [['Enter'], 'confirmar ordem'],
    [['Esc'], 'tirar do box'],
  ],
};

const TITLE_LEGEND: Legend = [[['Enter'], 'criar tarefa']];

interface MissionsOptions {
  enabled: boolean;
  today: string;
  turn: number;
  /** Enter on a card: the focus starts on it (a task first becomes a group). */
  onOpen: (item: BacklogItem) => void;
  /** Shift+→ (or the Agendar button): the card goes to the calendar as a ghost. */
  onPlace: (item: BacklogItem) => void;
  /** The card being taken to the calendar: dimmed here until it lands or the ghost is dropped. */
  placing?: string | undefined;
  /** Enter on the TAREFAS heading. */
  onCreate: () => void;
  /** What the selected card shows when it grows: sub-items of Projetos or the note's first tabs. */
  detailsFor: (item: BacklogItem) => CardDetails | undefined;
  onNotice: (text: string | undefined) => void;
}

export function useMissions({ enabled, today, turn, onOpen, onPlace, placing, onCreate, detailsFor, onNotice }: MissionsOptions) {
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
  };

  // --- deleted groups --------------------------------------------------------

  /** The deleted group asked about now: one at a time, the next once this one is decided. */
  const deleted = deletedQueue(list).find((item) => !handled.has(item.id));
  const head = deleted ? 1 : 0;

  const decideDeleted = (id: string, keep: boolean) => {
    const item = byId.get(id);
    if (item === undefined) return;
    const { deleted: _gone, ...kept } = item;
    // Kept: an ordinary mission from now on (not dealt into this view, to keep the cards still).
    finishCard(id, keep ? list.map((other) => (other.id === id ? kept : other)) : list.filter((other) => other.id !== id));
    void (keep ? keepMission(id) : completeDeleted(id)).then((result) => {
      if (!result.ok) onNotice(`Não consegui ${keep ? 'manter' : 'concluir'} "${item.title}": ${result.warnings.join(' ')}`);
    });
  };

  // --- comparison box ------------------------------------------------------

  /** What the column shows, top to bottom: the deleted group, the box, then the other cards. */
  const displayOf = (nextBox: string[]) => [...(deleted ? [deleted.id] : []), ...nextBox, ...order.filter((id) => !nextBox.includes(id))];
  const display = displayOf(box);
  // A decision or a refill can leave the selection past the end.
  if (display.length > 0 && selected > display.length - 1) setSelected(display.length - 1);
  const inBox = selected >= head && selected < head + box.length && confirmed === undefined;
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
      setSelected(head);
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

  /** A new line in the group's note (## Notas), shown on the card right away. */
  const saveNote = async (id: string, text: string) => {
    const result = await addNote(id, text);
    if (result.ok) {
      const note = { at: noteStamp(new Date()), text };
      setItems(itemsRef.current.map((other) => (other.id === id ? { ...other, notes: [...other.notes, note] } : other)));
    }
    return result.ok;
  };

  /** The ghost landed (Enter in the calendar): the card leaves this view. */
  const placed = (id: string) => {
    if (byId.has(id)) finishCard(id, list.filter((other) => other.id !== id));
  };

  const place = (id: string) => {
    const item = byId.get(id);
    if (item === undefined) return;
    setNotesOpen(false);
    onPlace(item);
  };

  const command = (cmd: HomeCommand): boolean => {
    const id = display[selected];
    if (id === undefined) return false;
    if (deleted && selected === 0) {
      if (cmd === 'complete') decideDeleted(id, false);
      else if (cmd === 'toggle') decideDeleted(id, true);
      else if (cmd === 'open') open(id);
      else return cmd === 'move-up' || cmd === 'move-down' || cmd === 'move-right' || cmd === 'postpone' || cmd === 'card-notes';
      return true;
    }
    if (cmd === 'move-up' || cmd === 'move-down') {
      if (inBox) boxMove(selected - head, selected - head + (cmd === 'move-up' ? -1 : 1));
      else boxAdd(id);
      return true;
    }
    if (cmd === 'back') {
      if (notesOpen) setNotesOpen(false);
      else if (inBox) boxRemove(id);
      else return false;
      return true;
    }
    if (cmd === 'open') {
      if (inBox) confirmBox();
      else open(id);
      return true;
    }
    if (inBox) return false;
    if (cmd === 'postpone') postpone(id);
    else if (cmd === 'move-right') place(id);
    else if (cmd === 'card-notes') setNotesOpen((value) => !value);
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
  const deletedCard: DeletedCard | undefined = deleted && {
    id: deleted.id,
    title: deleted.title,
    tabs: deleted.deleted!.tabs,
    ago: agoLabel(deleted.deleted!.since, now),
  };
  const boxCards = box.flatMap((id) => (byId.has(id) ? [toCard(byId.get(id)!)] : []));
  const cards = display.slice(head + box.length).flatMap((id) => (byId.has(id) ? [toCard(byId.get(id)!)] : []));
  const first = display[0] !== undefined ? byId.get(display[0]) : undefined;
  const selectedItem = display[selected] !== undefined ? byId.get(display[selected]!) : undefined;
  const mode =
    deleted && selected === 0
      ? 'deleted'
      : notesOpen && byId.get(display[selected] ?? '')?.kind !== 'task'
          ? 'notes'
          : inBox
            ? 'in-box'
            : box.length > 0
              ? 'box-open'
              : 'plain';

  const model: SectionModel = {
    id: 'missoes',
    label: 'TAREFAS',
    count: display.length,
    selected,
    select: (index) => {
      setSelected(index);
      setNotesOpen(false);
    },
    render: (active) => (
      <Backlog
        view={
          items === 'loading'
            ? { kind: 'loading' }
            : items === undefined
              ? { kind: 'unavailable' }
              : { kind: 'cards', deleted: deletedCard, box: boxCards, cards, total: list.length, confirmed: confirmed !== undefined }
        }
        selected={active ? selected : -1}
        notesOpen={notesOpen && active}
        onCloseNotes={() => setNotesOpen(false)}
        onSaveNote={saveNote}
        onDecideDeleted={decideDeleted}
        placing={placing}
        details={active && selectedItem && !notesOpen ? detailsFor(selectedItem) : undefined}
        onSelect={setSelected}
        onOpen={open}
        onPostpone={postpone}
        onPlace={(id) => {
          setSelected(display.indexOf(id));
          place(id);
        }}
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
          <span className="summary__meta">{display.length === 1 ? '1 tarefa agora' : `${display.length} tarefas agora`}</span>
        </>
      ) : (
        <span className="summary__meta">{items === undefined ? 'serviço fora do ar' : 'pronto por hoje'}</span>
      ),
    command,
    legend: LEGENDS[mode],
    title: { command: (cmd) => (cmd === 'open' ? (onCreate(), true) : false), legend: TITLE_LEGEND, click: onCreate },
  };

  return { model, byId, all: list, placed } as const;
}
