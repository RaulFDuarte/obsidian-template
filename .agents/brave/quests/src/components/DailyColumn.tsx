import { useState } from 'react';
import type { DailyRead } from '../flowBrave.ts';
import { middleClick } from '../openLink.ts';
import './DailyColumn.css';

interface DailyColumnProps {
  reads: DailyRead[];
  loading: boolean;
  unavailable: boolean;
  /** Sources that failed today (shown small, only when nothing came). */
  errors: string[];
  /** The one read shown in full; the others are one line. */
  expanded: number;
  /** Has the keyboard (and, in the mosaic, is expanded over its neighbours): the whole text shows. */
  active: boolean;
  onSelect: (index: number) => void;
  onOpen: (index: number) => void;
  onComments: (index: number) => void;
}

/** "Do dia" column: one read expanded (image on top, full width, then the
 * text), the rest collapsed. Presentational. */
export function DailyColumn({ reads, loading, unavailable, errors, expanded, active, onSelect, onOpen, onComments }: DailyColumnProps) {
  /** Images that failed to load: the read shows without one instead of a broken box. */
  const [broken, setBroken] = useState<ReadonlySet<string>>(new Set());
  return (
    <section className={`daily${active ? ' daily--active' : ''}`} aria-busy={loading}>
      <span className="section-label">DO DIA</span>
      {unavailable && <p className="daily__empty">Serviço flow-brave fora do ar.</p>}
      {!loading && !unavailable && reads.length === 0 && (
        <p className="daily__empty">{errors.length ? `Não consegui buscar hoje (${errors.join('; ')}).` : 'Nada hoje.'}</p>
      )}
      <ul className="daily__reads">
        {reads.map((read, index) => {
          const isExpanded = index === expanded;
          const image = isExpanded && read.image && !broken.has(read.image) ? read.image : undefined;
          return (
            <li
              key={read.source}
              className={[
                'daily__read',
                `daily__read--${read.kind}`,
                isExpanded && 'daily__read--expanded',
                active && isExpanded && 'daily__read--selected',
              ]
                .filter(Boolean)
                .join(' ')}
              onMouseEnter={() => onSelect(index)}
            >
              <button type="button" className="daily__open" onClick={() => onOpen(index)} {...middleClick(read.url)}>
                {image && (
                  <span className="daily__figure">
                    <img className="daily__image" src={image} alt="" loading="lazy" onError={() => setBroken(new Set(broken).add(image))} />
                  </span>
                )}
                <span className="daily__label">{read.label}</span>
                <span className="daily__title">{read.title}</span>
                {isExpanded && read.detail && <span className="daily__detail">{read.detail}</span>}
                {isExpanded && read.summary && <span className="daily__summary">{read.summary}</span>}
              </button>
              {isExpanded && read.commentsUrl && (
                <button type="button" className="daily__comments" onClick={() => onComments(index)} {...middleClick(read.commentsUrl)}>
                  <kbd>C</kbd> comentários
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
