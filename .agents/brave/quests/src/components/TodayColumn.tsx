import { useState, type ReactNode } from 'react';
import { CardDetailsView, type CardDetails } from './CardDetails.tsx';
import { MISSION_DRAG } from './Backlog.tsx';
import './TodayColumn.css';

export type TodayRow =
  | {
      kind: 'block';
      id: string;
      time: string;
      title: string;
      /** Quests of the active variant done, of how many (waiting ones left out). */
      done: number;
      total: number;
      /** Its window is on now. */
      now: boolean;
      /** How many variants it has (V only when there is a choice). */
      variants: number;
      /** Today's variant, when it is not the whole block. */
      variant?: string;
      /** The note's time, when the block was postponed today. */
      shiftedFrom?: string;
    }
  | {
      kind: 'task';
      id: string;
      /** Written in the task's text; untimed tasks sit at "now". */
      time?: string;
      title: string;
      category?: string;
      overdue: boolean;
      due: boolean;
      /** Done (a past or future day lists the ones already ticked). */
      done?: boolean;
      /** The Brave group it is, when it is one. */
      group?: string;
    };

interface TodayColumnProps {
  /** The HOJE heading with the view switch (Calendar.tsx). */
  header: ReactNode;
  rows: TodayRow[];
  loading: boolean;
  unavailable: boolean;
  /** The column shows today (the overdue ones and "prazo hoje" only make sense there). */
  isToday: boolean;
  hint?: string | undefined;
  /** Index of the selected row, or -1 when this column isn't the active one. */
  selected: number;
  /** The selected row grows to show these (sub-items, a block's quests). */
  details?: CardDetails | undefined;
  onSelect: (index: number) => void;
  onOpen: (index: number) => void;
  onComplete: (id: string) => void;
  /** A Tarefas card dropped here: it lands today (Alt = prazo). */
  onDrop: (cardId: string, due: boolean) => void;
}

/** "Hoje" column: routine blocks and today's agenda by time. Presentational. */
export function TodayColumn({ header, rows, loading, unavailable, isToday, hint, selected, details, onSelect, onOpen, onComplete, onDrop }: TodayColumnProps) {
  const [over, setOver] = useState(false);
  return (
    <section
      className={`today${selected >= 0 ? ' today--active' : ''}${over ? ' today--drop' : ''}`}
      aria-busy={loading}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes(MISSION_DRAG)) return;
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(event) => {
        setOver(false);
        const id = event.dataTransfer.getData(MISSION_DRAG);
        if (!id) return;
        event.preventDefault();
        onDrop(id, event.altKey);
      }}
    >
      {header}
      {unavailable && <p className="today__empty">Serviço flow-brave fora do ar.</p>}
      {!loading && !unavailable && rows.length === 0 && <p className="today__empty">{isToday ? 'Nada marcado para hoje.' : 'Nada marcado neste dia.'}</p>}
      <ul className="today__rows">
        {rows.map((row, index) => (
          <li
            key={row.id}
            className={[
              'today__row',
              `today__row--${row.kind}`,
              row.kind === 'block' && row.now && 'today__row--now',
              row.kind === 'block' && row.total > 0 && row.done === row.total && 'today__row--done',
              row.kind === 'task' && row.done && 'today__row--done',
              index === selected && 'today__row--selected',
            ]
              .filter(Boolean)
              .join(' ')}
            onMouseEnter={() => onSelect(index)}
          >
            <button type="button" className="today__open" onClick={() => onOpen(index)}>
              <span className="today__time">{row.time ?? ''}</span>
              <span className="today__text">
                <span className="today__title">
                  {row.kind === 'block' ? (
                    <>
                      Rotina · {row.title}
                      {row.variant && <span className="today__variant"> · {row.variant}</span>}
                      {row.total > 0 && (
                        <span className="today__count">
                          {' '}
                          {row.done} de {row.total}
                        </span>
                      )}
                    </>
                  ) : (
                    row.title
                  )}
                </span>
                {row.kind === 'block' && row.shiftedFrom && (
                  <span className="today__meta">
                    <span className="today__shifted">adiado de {row.shiftedFrom}</span>
                  </span>
                )}
                {row.kind === 'task' && (row.overdue || row.due || row.category || row.group) && (
                  <span className="today__meta">
                    {row.overdue && <span className="today__late">atrasada</span>}
                    {!row.overdue && row.due && <span className="today__late">{isToday ? 'prazo hoje' : 'prazo'}</span>}
                    {row.group && <span>grupo</span>}
                    {row.category && <span>{row.category}</span>}
                  </span>
                )}
              </span>
            </button>
            {row.kind === 'task' && !row.done && (
              <button type="button" className="today__done" onClick={() => onComplete(row.id)} title="Concluir (C)">
                ✓
              </button>
            )}
            {index === selected && details && <CardDetailsView details={details} />}
          </li>
        ))}
      </ul>
      {hint && <p className="today__empty">{hint}</p>}
    </section>
  );
}
