import { useEffect, useState, type DragEvent } from 'react';
import { isInsideExtension } from '../flowBrave.ts';
import { shortcutLabel, type Favorite } from '../favorites.ts';
import type { WeatherView } from '../useWeather.ts';
import type { Address } from '../useAddress.ts';
import { AddressBar } from './AddressBar.tsx';
import './TopBar.css';

/** "seg, 30 nov" */
export function shortDate(date: Date): string {
  const weekday = date.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
  const month = date.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '');
  return `${weekday}, ${date.getDate()} ${month}`;
}

/** The site's icon as the browser has it cached (the extension's `favicon` permission). */
const faviconUrl = (url: string) =>
  isInsideExtension() ? `${location.origin}/_favicon/?pageUrl=${encodeURIComponent(url)}&size=64` : undefined;

function FavoriteIcon({ name, url }: { name: string; url: string }) {
  const [failed, setFailed] = useState(false);
  const src = faviconUrl(url);
  return src && !failed ? (
    <img className="top-bar__icon" src={src} alt="" onError={() => setFailed(true)} />
  ) : (
    <span className="top-bar__icon top-bar__icon--letter">{name.slice(0, 1).toUpperCase()}</span>
  );
}

/** What ←/→ walk on the top bar, left to right. */
export type TopItem = { kind: 'weather' } | { kind: 'favorite'; index: number } | { kind: 'more' };

interface TopBarProps {
  items: TopItem[];
  /** The whole bookmarks bar; `items` says which are on show. */
  favorites: Favorite[];
  weather: WeatherView | undefined;
  address: Address;
  /** The item with the keyboard (undefined: the top bar doesn't have it). */
  selected: number | undefined;
  /** The favorite with the keyboard in the "+N" list. */
  listAt: number | undefined;
  listOpen: boolean;
  onMove: (from: number, to: number) => void;
  onCity: () => void;
  onToggleList: () => void;
  onCloseList: () => void;
}

const DRAG_TYPE = 'application/x-quests-favorite';

/**
 * Clock, date and today's weather on the left; the Brave bookmarks bar on
 * the right (keys 1-0, then Shift+1-0), with a "+N" for the rest. Drag a
 * favorite to reorder it on the bar itself.
 */
export function TopBar({ items, favorites, weather, address, selected, listAt, listOpen, onMove, onCity, onToggleList, onCloseList }: TopBarProps) {
  const [now, setNow] = useState(() => new Date());
  const [dropAt, setDropAt] = useState<number>();
  useEffect(() => {
    // Tick on the minute, not every second: the clock shows no seconds.
    let timer: number;
    const tick = () => {
      setNow(new Date());
      timer = window.setTimeout(tick, 60_000 - (Date.now() % 60_000) + 50);
    };
    timer = window.setTimeout(tick, 60_000 - (Date.now() % 60_000) + 50);
    return () => window.clearTimeout(timer);
  }, []);

  const isSelected = (kind: TopItem['kind'], index?: number) => {
    const item = selected === undefined ? undefined : items[selected];
    return item?.kind === kind && (item.kind !== 'favorite' || item.index === index);
  };
  const firstHidden = items.filter((item) => item.kind === 'favorite').length;
  const hidden = favorites.slice(firstHidden);

  const drag = (index: number) => ({
    draggable: true,
    onDragStart: (event: DragEvent) => {
      event.dataTransfer.setData(DRAG_TYPE, String(index));
      event.dataTransfer.effectAllowed = 'move';
    },
    onDragOver: (event: DragEvent) => {
      if (!event.dataTransfer.types.includes(DRAG_TYPE)) return;
      event.preventDefault();
      setDropAt(index);
    },
    onDragLeave: () => setDropAt((at) => (at === index ? undefined : at)),
    onDrop: (event: DragEvent) => {
      event.preventDefault();
      setDropAt(undefined);
      const from = Number(event.dataTransfer.getData(DRAG_TYPE));
      if (Number.isInteger(from) && from !== index) onMove(from, index);
    },
    onDragEnd: () => setDropAt(undefined),
  });

  const tile = (favorite: Favorite, index: number, inList: boolean) => {
    const key = shortcutLabel(index);
    const chosen = inList ? listAt === index : isSelected('favorite', index);
    return (
      <a
        key={favorite.id}
        className={`top-bar__app${inList ? ' top-bar__app--row' : ''}${chosen ? ' top-bar__app--selected' : ''}${dropAt === index ? ' top-bar__app--drop' : ''}`}
        href={favorite.url}
        title={favorite.url}
        {...drag(index)}
      >
        <span className="top-bar__tile">
          <FavoriteIcon name={favorite.title} url={favorite.url} />
          {key && <span className="top-bar__key">{key}</span>}
        </span>
        <span className="top-bar__name">{favorite.title}</span>
      </a>
    );
  };

  return (
    <header className="top-bar">
      <div className="top-bar__clock">
        <time className="top-bar__time" dateTime={now.toISOString()}>
          {now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
        </time>
        <span className="top-bar__date">{shortDate(now)}</span>
        {weather && (
          <button
            type="button"
            className={`top-bar__weather${isSelected('weather') ? ' top-bar__weather--selected' : ''}`}
            onClick={onCity}
            aria-label={`${weather.line}, ${weather.place}`}
          >
            <span>{weather.line}</span>
            <span className="top-bar__place">{weather.place}</span>
          </button>
        )}
      </div>
      <AddressBar address={address} />
      {favorites.length > 0 && (
        <nav className="top-bar__apps" aria-label="Favoritos">
          {favorites.slice(0, firstHidden).map((favorite, index) => tile(favorite, index, false))}
          {hidden.length > 0 && (
            <div className="top-bar__more-wrap">
              <button
                type="button"
                className={`top-bar__app top-bar__more${isSelected('more') ? ' top-bar__app--selected' : ''}`}
                onClick={onToggleList}
                aria-expanded={listOpen}
              >
                <span className="top-bar__tile">+{hidden.length}</span>
                <span className="top-bar__name">mais</span>
              </button>
              {listOpen && (
                <>
                  <div className="top-bar__list-veil" onClick={onCloseList} aria-hidden="true" />
                  <div className="top-bar__list" role="menu">
                    {hidden.map((favorite, offset) => tile(favorite, firstHidden + offset, true))}
                  </div>
                </>
              )}
            </div>
          )}
        </nav>
      )}
    </header>
  );
}
