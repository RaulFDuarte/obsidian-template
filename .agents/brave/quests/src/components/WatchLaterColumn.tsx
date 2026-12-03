import type { Video } from '../watchLater.ts';
import { middleClick } from '../openLink.ts';
import './WatchLaterColumn.css';

export type WatchLaterView =
  | { kind: 'loading' }
  | { kind: 'unavailable'; reason: string }
  | { kind: 'videos'; videos: Video[]; warning?: string; updating?: boolean };

interface WatchLaterColumnProps {
  view: WatchLaterView;
  /** Index of the selected video, or -1 when this column isn't the active one. */
  selected: number;
  onSelect: (index: number) => void;
  onOpen: (id: string) => void;
  onRemove: (id: string) => void;
  onRefresh: () => void;
}

/** "Assistir mais tarde" column: a few videos from YouTube's Watch Later,
 * after the newest of each followed channel (a border of their own).
 * Presentational; which videos and what the keys do come from upstream
 * (watchLater.ts, Home.tsx, App.tsx). */
export function WatchLaterColumn({ view, selected, onSelect, onOpen, onRemove, onRefresh }: WatchLaterColumnProps) {
  const label = <span className="section-label">ASSISTIR MAIS TARDE</span>;

  if (view.kind === 'loading') {
    return (
      <section className="watch-later watch-later--empty" aria-busy="true">
        {label}
        <p className="watch-later__empty-text">Lendo a lista do YouTube…</p>
      </section>
    );
  }

  if (view.kind === 'unavailable') {
    return (
      <section className="watch-later watch-later--empty">
        {label}
        <p className="watch-later__empty-text">{view.reason}</p>
        <button type="button" className="watch-later__retry" onClick={onRefresh}>
          <kbd>U</kbd> tentar de novo
        </button>
      </section>
    );
  }

  if (view.videos.length === 0) {
    return (
      <section className="watch-later watch-later--empty">
        {label}
        <p className="watch-later__empty-text">Nada para ver agora.</p>
      </section>
    );
  }

  return (
    <section className={`watch-later${selected >= 0 ? ' watch-later--active' : ''}`}>
      <span className="section-label">
        ASSISTIR MAIS TARDE
        {view.updating && <span className="watch-later__updating"> · ATUALIZANDO…</span>}
      </span>
      {view.warning && (
        <p className="watch-later__warning">
          {view.warning} <kbd>U</kbd> tenta de novo.
        </p>
      )}
      <ul className="watch-later__videos">
        {view.videos.map((video, index) => (
          <li
            key={video.id}
            className={`watch-later__video${video.followed ? ' watch-later__video--followed' : ''}${index === selected ? ' watch-later__video--selected' : ''}`}
            onMouseEnter={() => onSelect(index)}
          >
            <button type="button" className="watch-later__open" onClick={() => onOpen(video.id)} {...middleClick(video.url)}>
              <span className="watch-later__thumb">
                <img src={video.thumbnail} alt="" loading="lazy" />
                {video.duration && <span className="watch-later__duration">{video.duration}</span>}
              </span>
              <span className="watch-later__text">
                <span className="watch-later__title">{video.title}</span>
                <span className="watch-later__channel">
                  {video.followed && <span className="watch-later__followed">● seguido · </span>}
                  {video.channel}
                </span>
              </span>
            </button>
            <button type="button" className="watch-later__remove" onClick={() => onRemove(video.id)}>
              {video.followed ? 'Dispensar' : 'Remover'}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
