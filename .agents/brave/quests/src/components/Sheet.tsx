import type { ReactNode } from 'react';
import type { Legend } from '../sections.ts';
import './Sheet.css';

interface SheetProps {
  /** Small caps line over the title ("NOVA TAREFA", "ALMOÇO"). */
  label: string;
  title?: ReactNode;
  /** The sheet's keys, shown at its foot (it owns the keyboard while open). */
  legend: Legend;
  /** A click on the blurred page around it (Esc is the sheet content's own business). */
  onDismiss: () => void;
  children: ReactNode;
  /** Wider panel, for the day strip. */
  wide?: boolean;
  className?: string;
}

/**
 * A modal panel over the blurred page: the mission creator, the day strip of
 * A, the relative dial of a routine block and "Qual variante?". Like the
 * config overlay, it shows its own keys at its foot.
 */
export function Sheet({ label, title, legend, onDismiss, children, wide = false, className }: SheetProps) {
  return (
    <div className={`sheet${className ? ` ${className}` : ''}`} role="dialog" aria-modal="true" aria-label={label}>
      <div className="sheet__veil" aria-hidden="true" onClick={onDismiss} />
      <div className={`sheet__panel${wide ? ' sheet__panel--wide' : ''}`}>
        <header className="sheet__head">
          <span className="sheet__label">{label}</span>
          {title && <h2 className="sheet__title">{title}</h2>}
        </header>
        <div className="sheet__body">{children}</div>
        <p className="sheet__keys keys" aria-hidden="true">
          {legend.map(([keys, text]) => (
            <span key={`${keys.join('+')} ${text}`}>
              {keys.map((key) => (
                <kbd key={key}>{key}</kbd>
              ))}{' '}
              {text}
            </span>
          ))}
        </p>
      </div>
    </div>
  );
}
