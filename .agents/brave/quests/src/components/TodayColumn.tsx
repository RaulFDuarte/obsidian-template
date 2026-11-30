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
      /** The Brave group it is, when it is one. */
      group?: string;
    };

interface TodayColumnProps {
  rows: TodayRow[];
  loading: boolean;
  unavailable: boolean;
  hint?: string | undefined;
  /** Index of the selected row, or -1 when this column isn't the active one. */
  selected: number;
  onSelect: (index: number) => void;
  onOpen: (index: number) => void;
  onComplete: (id: string) => void;
}

/** "Hoje" column: routine blocks and today's agenda by time. Presentational. */
export function TodayColumn({ rows, loading, unavailable, hint, selected, onSelect, onOpen, onComplete }: TodayColumnProps) {
  return (
    <section className={`today${selected >= 0 ? ' today--active' : ''}`} aria-busy={loading}>
      <span className="section-label">HOJE</span>
      {unavailable && <p className="today__empty">Serviço flow-brave fora do ar.</p>}
      {!loading && !unavailable && rows.length === 0 && <p className="today__empty">Nada marcado para hoje.</p>}
      <ul className="today__rows">
        {rows.map((row, index) => (
          <li
            key={row.id}
            className={[
              'today__row',
              `today__row--${row.kind}`,
              row.kind === 'block' && row.now && 'today__row--now',
              row.kind === 'block' && row.total > 0 && row.done === row.total && 'today__row--done',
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
                {row.kind === 'task' && (row.overdue || row.due || row.category || row.group) && (
                  <span className="today__meta">
                    {row.overdue && <span className="today__late">atrasada</span>}
                    {!row.overdue && row.due && <span className="today__late">prazo hoje</span>}
                    {row.group && <span>grupo</span>}
                    {row.category && <span>{row.category}</span>}
                  </span>
                )}
              </span>
            </button>
            {row.kind === 'task' && (
              <button type="button" className="today__done" onClick={() => onComplete(row.id)} title="Concluir (C)">
                ✓
              </button>
            )}
          </li>
        ))}
      </ul>
      {hint && <p className="today__empty">{hint}</p>}
    </section>
  );
}
