/**
 * The top bar as a keyboard area (TopModel): the weather, the favorites on
 * show (config "Favoritos no topo", 10 to 20) and, past that, a "+N" that
 * opens the rest. ←/→ walk, Shift+←/→ move the favorite (on the bookmarks
 * bar itself), Enter opens. 1-0 and Shift+1-0 open the first 20 from
 * anywhere on the home.
 */

import { useState } from 'react';
import { TopBar, type TopItem } from './components/TopBar.tsx';
import { indexForKey } from './favorites.ts';
import type { Favorites } from './useFavorites.ts';
import type { WeatherView } from './useWeather.ts';
import { useAddress } from './useAddress.ts';
import type { HomeCommand, Legend, TopModel } from './sections.ts';

const open = (url: string) => window.location.assign(url);

const LEGENDS = {
  weather: [
    [['←', '→'], 'favoritos'],
    [['Enter'], 'trocar a cidade'],
    [['↓'], 'voltar'],
  ],
  favorite: [
    [['←', '→'], 'escolher'],
    [['Shift', '←', '→'], 'mover'],
    [['Enter'], 'abrir'],
    [['↓'], 'voltar'],
  ],
  more: [
    [['←', '→'], 'escolher'],
    [['Enter'], 'ver o resto'],
    [['↓'], 'voltar'],
  ],
  list: [
    [['↑', '↓'], 'escolher'],
    [['Shift', '↑', '↓'], 'mover'],
    [['Enter'], 'abrir'],
    [['Esc'], 'fechar'],
  ],
} satisfies Record<string, Legend>;

interface TopOptions {
  favorites: Favorites;
  /** Favorites on the bar before the "+N". */
  limit: number;
  weather: WeatherView | undefined;
  /** Enter on the weather: the config, at the city. */
  onCity: () => void;
}

export function useTop({ favorites: { favorites, move }, limit, weather, onCity }: TopOptions): TopModel {
  const address = useAddress();
  const [selected, setSelected] = useState(0);
  /** The "+N" list is open, on this favorite (index in the whole list). */
  const [listAt, setListAt] = useState<number>();

  const shown = favorites.slice(0, limit);
  const hidden = favorites.length - shown.length;
  const items: TopItem[] = [
    ...(weather ? [{ kind: 'weather' } as const] : []),
    ...shown.map((_, index) => ({ kind: 'favorite', index }) as const),
    ...(hidden > 0 ? [{ kind: 'more' } as const] : []),
  ];
  const at = Math.min(selected, items.length - 1);
  const item = items[at];
  const entry = weather && shown.length ? 1 : 0;
  const list = listAt !== undefined && hidden > 0 ? Math.min(Math.max(listAt, limit), favorites.length - 1) : undefined;

  const reorder = (from: number, to: number) => {
    if (to < 0 || to >= favorites.length) return;
    move(from, to);
    return to;
  };

  const command = (cmd: HomeCommand): boolean => {
    if (list !== undefined) {
      if (cmd === 'up' || cmd === 'down') setListAt(Math.min(favorites.length - 1, Math.max(limit, list + (cmd === 'up' ? -1 : 1))));
      else if (cmd === 'move-up' || cmd === 'move-down') {
        const to = reorder(list, list + (cmd === 'move-up' ? -1 : 1));
        if (to !== undefined && to >= limit) setListAt(to);
        else if (to !== undefined) {
          // Moved onto the bar: follow it there.
          setListAt(undefined);
          setSelected(items.findIndex((candidate) => candidate.kind === 'favorite' && candidate.index === to));
        }
      } else if (cmd === 'open') open(favorites[list]!.url);
      else if (cmd === 'back' || cmd === 'left') setListAt(undefined);
      return true; // the list owns the keyboard while open
    }
    if (cmd === 'left' || cmd === 'right') {
      setSelected(Math.min(items.length - 1, Math.max(0, at + (cmd === 'left' ? -1 : 1))));
      return true;
    }
    if ((cmd === 'move-left' || cmd === 'move-right') && item?.kind === 'favorite') {
      const to = reorder(item.index, item.index + (cmd === 'move-left' ? -1 : 1));
      // Past the last one on show it goes behind the "+N": the selection stays on the bar.
      if (to !== undefined && to < limit) setSelected(at + (cmd === 'move-left' ? -1 : 1));
      return true;
    }
    if (cmd === 'open' && item) {
      if (item.kind === 'weather') onCity();
      else if (item.kind === 'favorite') open(favorites[item.index]!.url);
      else setListAt(limit);
      return true;
    }
    return false;
  };

  const shortcut = (event: KeyboardEvent): boolean => {
    const index = indexForKey(event.code, event.shiftKey);
    const favorite = index === undefined ? undefined : favorites[index];
    if (favorite) open(favorite.url);
    return favorite !== undefined;
  };

  return {
    count: items.length,
    selected: at,
    select: setSelected,
    entry,
    address: { focused: address.focused, legend: address.legend, focus: address.focus, blur: address.blur },
    command,
    shortcut,
    legend: list !== undefined ? LEGENDS.list : LEGENDS[item?.kind ?? 'favorite'],
    render: (active) => (
      <TopBar
        items={items}
        favorites={favorites}
        weather={weather}
        address={address}
        selected={active ? at : undefined}
        listAt={active ? list : undefined}
        onMove={reorder}
        onCity={onCity}
        onToggleList={() => setListAt(list === undefined ? limit : undefined)}
        listOpen={list !== undefined}
        onCloseList={() => setListAt(undefined)}
      />
    ),
  };
}
