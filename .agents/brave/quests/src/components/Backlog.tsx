import { useState } from 'react';
import { NoteInput } from './NoteInput.tsx';
import { CardDetailsView, type CardDetails } from './CardDetails.tsx';
import './Backlog.css';

export interface BacklogCard {
  id: string;
  title: string;
  /** An undated task of Projetos, with no tab group yet: Enter creates one. */
  task: boolean;
  /** The task right above it in Projetos (its epic). */
  epic?: string;
  category?: string;
  /** Already-formatted "parado há…" label (backlog.parkedLabel). */
  parked: string;
  /** Only when rulesEngine.neglectMotivation decided it's worth showing. */
  motivationHint?: string;
  /** The group's own notes ("YYYY-MM-DD HH:mm" + text), oldest first. */
  notes: { at: string; text: string }[];
  /** Place in the whole backlog by priority (1 = top); only once ranked. */
  rank?: number;
  /** Rating change from the comparison just confirmed. */
  delta?: number;
}

/** A group deleted in Brave, asked about on top of the column (one at a time). */
export interface DeletedCard {
  id: string;
  title: string;
  /** Tabs its note still keeps: they come back on reopen. */
  tabs: number;
  /** Already-formatted "há 2 min". */
  ago: string;
}

export type BacklogView =
  | { kind: 'loading' }
  | { kind: 'unavailable' }
  | {
      kind: 'cards';
      /** A deleted group waiting for the user's call: shown first, at index 0. */
      deleted?: DeletedCard | undefined;
      /** The comparison box, in the user's order (empty = no box). */
      box: BacklogCard[];
      /** The other cards. */
      cards: BacklogCard[];
      /** Size of the whole backlog, for "#n de N". */
      total: number;
      /** The box was just confirmed: show the changes, no more edits. */
      confirmed: boolean;
    };

export type { CardDetails };

/** The drag type of a card dropped on Hoje's calendar (the data is the card's id). */
export const MISSION_DRAG = 'application/x-flow-missao';

interface BacklogProps {
  view: BacklogView;
  /** The card being taken to the calendar (Shift+→): dimmed until it lands. */
  placing?: string | undefined;
  /** The selected card grows to show these (sub-items or the note's first tabs). */
  details?: CardDetails | undefined;
  /** The Agendar button: the mouse side of Shift+→. */
  onPlace: (id: string) => void;
  /** Index of the selected card over box + cards, or -1 when this column isn't the active one. */
  selected: number;
  /** Notes are open for the selected card (I): its notes and a field for a
   * new one (groups only). Hover also shows the notes. */
  notesOpen: boolean;
  onCloseNotes: () => void;
  /** Resolves true when the note landed in the group's Obsidian note. */
  onSaveNote: (id: string, text: string) => Promise<boolean>;
  /** The deleted group's call: keep (Space) or done (C). Enter reopens via onOpen. */
  onDecideDeleted: (id: string, keep: boolean) => void;
  onSelect: (index: number) => void;
  onOpen: (id: string) => void;
  onPostpone: (id: string) => void;
  /** Mouse alternatives to Shift+↑/↓ and Esc: drag into, within and out of the box. */
  onBoxAdd: (id: string, at?: number) => void;
  onBoxMove: (from: number, to: number) => void;
  onBoxRemove: (id: string) => void;
  onConfirm: () => void;
}

/**
 * Tarefas column on the home screen (tab groups and undated tasks, one list). Presentational like the other
 * components — which cards, their order, and what the keys do are decided
 * upstream (backlog.ts, Home.tsx, useHome.ts).
 *
 * Deliberately shows no size of any kind (tab count, effort): see the
 * constraint in types.ts / backlog.ts. Notes are shown as the user wrote
 * them; their count isn't shown either, only that there are some. The
 * priority place ("#7 de 41") is shown: it's the user's own judgment.
 */
export function Backlog(props: BacklogProps) {
  const { view, selected, notesOpen, details, onSelect, onOpen, onPostpone } = props;
  const [dragging, setDragging] = useState<{ id: string; boxIndex: number }>();

  if (view.kind === 'loading') {
    return <section className="backlog" aria-busy="true" />;
  }

  if (view.kind === 'unavailable') {
    return (
      <section className="backlog backlog--empty">
        <span className="section-label">TAREFAS</span>
        <p className="backlog__empty-text">Serviço flow-brave fora do ar.</p>
      </section>
    );
  }

  if (view.cards.length === 0 && view.box.length === 0 && !view.deleted) {
    return (
      <section className="backlog backlog--empty">
        <span className="section-label">TAREFAS</span>
        <h2 className="backlog__done">Pronto por hoje</h2>
        <p className="backlog__empty-text">Nada parado pedindo atenção agora.</p>
      </section>
    );
  }

  const head = view.deleted ? 1 : 0;
  const fromBox = dragging !== undefined && dragging.boxIndex >= 0;
  const showBox = view.box.length > 0 || (dragging !== undefined && !fromBox);

  const card = (item: BacklogCard, index: number, boxIndex: number) => (
    <li
      key={item.id}
      className={[
        'backlog__card',
        boxIndex >= 0 && 'backlog__card--boxed',
        index === selected && 'backlog__card--selected',
        index === selected && notesOpen && 'backlog__card--notes-open',
        item.id === dragging?.id && 'backlog__card--dragging',
        item.id === props.placing && 'backlog__card--placing',
      ]
        .filter(Boolean)
        .join(' ')}
      draggable={!view.confirmed}
      onDragStart={(event) => {
        setDragging({ id: item.id, boxIndex });
        // The calendar takes it too: dropped on a day, it lands there (Alt = prazo).
        event.dataTransfer.setData(MISSION_DRAG, item.id);
        event.dataTransfer.effectAllowed = 'move';
      }}
      onDragEnd={() => setDragging(undefined)}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        if (dragging === undefined || boxIndex < 0) return; // the list below handles drops outside the box
        event.stopPropagation();
        if (fromBox) props.onBoxMove(dragging.boxIndex, boxIndex);
        else props.onBoxAdd(dragging.id, boxIndex);
        setDragging(undefined);
      }}
      onMouseEnter={() => onSelect(index)}
    >
      <div className="backlog__row">
        <button type="button" className="backlog__open" onClick={() => (boxIndex >= 0 ? undefined : onOpen(item.id))}>
          <span className="backlog__title">{item.title}</span>
          <span className="backlog__meta">
            {item.category && <span className="backlog__category">{item.category}</span>}
            {item.epic && <span className="backlog__epic">{item.epic}</span>}
            {item.task ? <span>sem grupo · {item.parked.replace(/^parado /, '')}</span> : <span>{item.parked}</span>}
            {item.notes.length > 0 && <span className="backlog__has-notes">notas</span>}
            {item.rank !== undefined && (
              <span className="backlog__rank">
                #{item.rank} de {view.total}
              </span>
            )}
          </span>
          {item.motivationHint && <span className="backlog__motivation">{item.motivationHint}</span>}
          {item.task && index === selected && boxIndex < 0 && (
            <span className="backlog__hint keys">
              <kbd>Enter</kbd> cria o grupo e foca
            </span>
          )}
        </button>
        {item.delta !== undefined ? (
          <span className={`backlog__delta backlog__delta--${item.delta > 0 ? 'up' : item.delta < 0 ? 'down' : 'same'}`}>
            {item.delta > 0 ? `▲ ${item.delta}` : item.delta < 0 ? `▼ ${-item.delta}` : '= 0'}
          </span>
        ) : (
          boxIndex < 0 && (
            <span className="backlog__actions">
              <button type="button" className="backlog__postpone" onClick={() => props.onPlace(item.id)} title="Levar ao calendário (Shift+→)">
                Agendar
              </button>
              <button type="button" className="backlog__postpone" onClick={() => onPostpone(item.id)}>
                Adiar
              </button>
            </span>
          )
        )}
      </div>
      {index === selected && details && boxIndex < 0 && <CardDetailsView details={details} />}
      {item.notes.length > 0 && (
        <ul className="backlog__notes">
          {item.notes.map((note) => (
            <li key={`${note.at}|${note.text}`}>
              <span className="backlog__note-at">{note.at}</span> {note.text}
            </li>
          ))}
        </ul>
      )}
      {index === selected && notesOpen && (
        <div
          className="backlog__note-new"
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            (event.target as HTMLElement).blur();
            props.onCloseNotes();
          }}
        >
          {item.task ? (
            <p className="backlog__note-hint keys">
              As notas ficam no grupo da tarefa: <kbd>Enter</kbd> cria o grupo.
            </p>
          ) : (
            <NoteInput key={item.id} autoFocus placeholder="Nova nota sobre esta tarefa…" onSave={(text) => props.onSaveNote(item.id, text)} />
          )}
        </div>
      )}
    </li>
  );

  const deleted = view.deleted;
  const deletedSelected = deleted !== undefined && selected === 0;

  return (
    <section className={`backlog${selected >= 0 ? ' backlog--active' : ''}`}>
      <span className="section-label">TAREFAS</span>
      {deleted && (
        <div
          className={`backlog__deleted${deletedSelected ? ' backlog__deleted--selected' : ''}`}
          role="alert"
          onMouseEnter={() => onSelect(0)}
        >
          <span className="backlog__deleted-label">⚠ GRUPO EXCLUÍDO · CONCLUIU?</span>
          <span className="backlog__title">{deleted.title}</span>
          <span className="backlog__meta">
            <span>
              {deleted.tabs === 1 ? '1 aba salva na nota' : `${deleted.tabs} abas salvas na nota`} · excluído {deleted.ago}
            </span>
          </span>
          <span className="backlog__deleted-actions keys">
            <button type="button" onClick={() => props.onDecideDeleted(deleted.id, false)}>
              <kbd>C</kbd> concluir
            </button>
            <button type="button" onClick={() => onOpen(deleted.id)}>
              <kbd>Enter</kbd> reabrir
            </button>
            <button type="button" onClick={() => props.onDecideDeleted(deleted.id, true)}>
              <kbd>Espaço</kbd> manter tarefa
            </button>
          </span>
        </div>
      )}
      {showBox && (
        <div
          className={`backlog__box${view.confirmed ? ' backlog__box--confirmed' : ''}`}
          onDragOver={(event) => event.preventDefault()}
          onDrop={() => {
            if (dragging !== undefined && !fromBox) props.onBoxAdd(dragging.id);
            setDragging(undefined);
          }}
        >
          <span className="backlog__box-label">
            {view.confirmed ? 'PRIORIDADE ATUALIZADA' : 'COMPARAR · mais importante no topo'}
          </span>
          {view.box.length > 0 ? (
            <ul className="backlog__cards backlog__cards--box">{view.box.map((item, i) => card(item, head + i, i))}</ul>
          ) : (
            <p className="backlog__box-hint">Solte aqui para comparar</p>
          )}
          {!view.confirmed && view.box.length > 0 && (
            <button type="button" className="backlog__confirm" disabled={view.box.length < 2} onClick={props.onConfirm}>
              {view.box.length < 2 ? 'Leve mais um card para comparar' : 'Confirmar ordem'}
            </button>
          )}
        </div>
      )}
      <ul
        className="backlog__cards"
        onDragOver={(event) => event.preventDefault()}
        onDrop={() => {
          if (dragging !== undefined && fromBox) props.onBoxRemove(dragging.id);
          setDragging(undefined);
        }}
      >
        {view.cards.map((item, i) => card(item, head + view.box.length + i, -1))}
      </ul>
    </section>
  );
}
