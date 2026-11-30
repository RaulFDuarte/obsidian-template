import type { DailyRead } from '../flowBrave.ts';
import './DailyColumn.css';

interface DailyColumnProps {
  reads: DailyRead[];
  loading: boolean;
  unavailable: boolean;
  /** Sources that failed today (shown small, only when nothing came). */
  errors: string[];
  /** The one read shown in full; the others are one line. */
  expanded: number;
  active: boolean;
  onSelect: (index: number) => void;
  onOpen: (index: number) => void;
}

/** "Do dia" column: one read expanded, the rest collapsed. Presentational. */
export function DailyColumn({ reads, loading, unavailable, errors, expanded, active, onSelect, onOpen }: DailyColumnProps) {
  return (
    <section className={`daily${active ? ' daily--active' : ''}`} aria-busy={loading}>
      <span className="section-label">DO DIA</span>
      {unavailable && <p className="daily__empty">Serviço flow-brave fora do ar.</p>}
      {!loading && !unavailable && reads.length === 0 && (
        <p className="daily__empty">{errors.length ? `Não consegui buscar hoje (${errors.join('; ')}).` : 'Nada hoje.'}</p>
      )}
      <ul className="daily__reads">
        {reads.map((read, index) => (
          <li
            key={read.kind}
            className={[
              'daily__read',
              `daily__read--${read.kind}`,
              index === expanded && 'daily__read--expanded',
              active && index === expanded && 'daily__read--selected',
            ]
              .filter(Boolean)
              .join(' ')}
            onMouseEnter={() => onSelect(index)}
          >
            <button type="button" className="daily__open" onClick={() => onOpen(index)}>
              <span className="daily__label">{read.label}</span>
              <span className="daily__title">{read.title}</span>
              {index === expanded && read.summary && <span className="daily__summary">{read.summary}</span>}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
