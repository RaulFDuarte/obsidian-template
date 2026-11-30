import { useState } from 'react';
import './Backlog.css';

export interface BacklogCard {
  id: string;
  title: string;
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

export type BacklogView =
  | { kind: 'loading' }
  | { kind: 'unavailable' }
  | {
      kind: 'cards';
      /** The comparison box, in the user's order (empty = no box). */
      box: BacklogCard[];
      /** The other cards. */
      cards: BacklogCard[];
      /** Size of the whole backlog, for "#n de N". */
      total: number;
      /** The box was just confirmed: show the changes, no more edits. */
      confirmed: boolean;
    };

interface BacklogProps {
  view: BacklogView;
  /** Index of the selected card over box + cards, or -1 when this column isn't the active one. */
  selected: number;
  /** Notes are expanded for the selected card (toggled with N); hover also shows them. */
  notesOpen: boolean;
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
 * Backlog column on the home screen. Presentational like the other
 * components — which cards, their order, and what the keys do are decided
 * upstream (backlog.ts, Home.tsx, useHome.ts).
 *
 * Deliberately shows no size of any kind (tab count, effort): see the
 * constraint in types.ts / backlog.ts. Notes are shown as the user wrote
 * them; their count isn't shown either, only that there are some. The
 * priority place ("#7 de 41") is shown: it's the user's own judgment.
 */
export function Backlog(props: BacklogProps) {
  const { view, selected, notesOpen, onSelect, onOpen, onPostpone } = props;
  const [dragging, setDragging] = useState<{ id: string; boxIndex: number }>();

  if (view.kind === 'loading') {
    return <section className="backlog" aria-busy="true" />;
  }

  if (view.kind === 'unavailable') {
    return (
      <section className="backlog backlog--empty">
        <span className="backlog__label">BACKLOG</span>
        <p className="backlog__empty-text">Serviço flow-brave fora do ar.</p>
      </section>
    );
  }

  if (view.cards.length === 0 && view.box.length === 0) {
    return (
      <section className="backlog backlog--empty">
        <span className="backlog__label">BACKLOG</span>
        <h2 className="backlog__done">Pronto por hoje</h2>
        <p className="backlog__empty-text">Nada parado pedindo atenção agora.</p>
      </section>
    );
  }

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
      ]
        .filter(Boolean)
        .join(' ')}
      draggable={!view.confirmed}
      onDragStart={() => setDragging({ id: item.id, boxIndex })}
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
            <span>{item.parked}</span>
            {item.notes.length > 0 && <span className="backlog__has-notes">notas</span>}
            {item.rank !== undefined && (
              <span className="backlog__rank">
                #{item.rank} de {view.total}
              </span>
            )}
          </span>
          {item.motivationHint && <span className="backlog__motivation">{item.motivationHint}</span>}
        </button>
        {item.delta !== undefined ? (
          <span className={`backlog__delta backlog__delta--${item.delta > 0 ? 'up' : item.delta < 0 ? 'down' : 'same'}`}>
            {item.delta > 0 ? `▲ ${item.delta}` : item.delta < 0 ? `▼ ${-item.delta}` : '= 0'}
          </span>
        ) : (
          boxIndex < 0 && (
            <button type="button" className="backlog__postpone" onClick={() => onPostpone(item.id)}>
              Adiar
            </button>
          )
        )}
      </div>
      {item.notes.length > 0 && (
        <ul className="backlog__notes">
          {item.notes.map((note) => (
            <li key={`${note.at}|${note.text}`}>
              <span className="backlog__note-at">{note.at}</span> {note.text}
            </li>
          ))}
        </ul>
      )}
    </li>
  );

  return (
    <section className={`backlog${selected >= 0 ? ' backlog--active' : ''}`}>
      <span className="backlog__label">BACKLOG</span>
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
            <ul className="backlog__cards backlog__cards--box">{view.box.map((item, i) => card(item, i, i))}</ul>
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
        {view.cards.map((item, i) => card(item, view.box.length + i, -1))}
      </ul>
    </section>
  );
}
