/**
 * A screen over the page (Projetos, Notas e recursos, the palette): the rest
 * blurred behind, a raised panel, and the panel's own key legend at the
 * bottom. A click on the blur closes it. While one is open, the page's keys
 * are paused (App passes `paused` to Home).
 */

import type { ReactNode } from 'react';
import type { Legend } from '../sections.ts';
import './Overlay.css';

interface OverlayProps {
  /** Modifier for the panel's size and place (`overlay--projects`, `overlay--palette`...). */
  variant: string;
  label: string;
  onClose: () => void;
  legend: Legend;
  /** Right side of the header (a status, a count). */
  aside?: ReactNode;
  notice?: string | undefined;
  children: ReactNode;
}

export function Overlay({ variant, label, onClose, legend, aside, notice, children }: OverlayProps) {
  return (
    <div className={`overlay overlay--${variant}`} role="dialog" aria-label={label}>
      <div className="overlay__veil" onMouseDown={onClose} />
      <section className="overlay__panel">
        <header className="overlay__header">
          <span className="section-label overlay__label">{label}</span>
          {aside}
        </header>
        <div className="overlay__body">{children}</div>
        <footer className="overlay__footer">
          {notice && <p className="overlay__notice">{notice}</p>}
          <p className="overlay__keys keys" aria-hidden="true">
            {legend.map(([keys, text]) => (
              <span key={text}>
                {keys.map((key) => (
                  <kbd key={key}>{key}</kbd>
                ))}{' '}
                {text}
              </span>
            ))}
          </p>
        </footer>
      </section>
    </div>
  );
}
