import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { fetchSync, fetchSyncQr, removeSyncToken, saveSyncCredentials, searchCities, syncNow, type ActionResult, type SyncStatus, type City, type Config, type DailyEntry, type SectionId } from '../flowBrave.ts';
import { SECTION_NAMES } from '../useConfig.ts';
import { clampFavorites, FAVORITES_MAX, FAVORITES_MIN, moved } from '../favorites.ts';
import { PRESET_IDS, PRESETS, type PresetId } from '../theme/presets.ts';
import { BLUR_MAX, BLUR_MIN, BLUR_STEP, isHex, isImageUrl, resolveTokens, themeProblems, type Background, type ThemeSetting } from '../theme/theme.ts';
import { ownedByTarget, type Legend } from '../sections.ts';
import { clampRotation, cycleState, entryName, MAX_FIXED, MAX_ROTATION, MIN_ROTATION, missingDefaults, removeEntry, restoreDefaults, saveFeed } from '../dailyReads.ts';
import './ConfigOverlay.css';

type ListName = 'channels' | 'feeds';
type View =
  | { kind: 'main' }
  | { kind: 'section'; id: SectionId }
  | { kind: 'form'; list: ListName; index: number; back: View; at: number }
  | { kind: 'city'; back: View; at: number }
  | { kind: 'sync'; back: View; at: number }
  | { kind: 'theme' }
  | { kind: 'theme-form'; field: ThemeField; back: View; at: number };

type ThemeField = 'accent' | 'background';

/** A heading over a group of rows. */
interface Zone {
  title: string;
  hint?: string;
}

/**
 * One line of a config screen. A new kind of setting is a new kind here, a
 * case in rowsOf (where it shows), in `act` (what its keys do), in
 * ConfigRow (how it looks) and its legend.
 */
type Row = { zone?: Zone } & (
  | { kind: 'section'; id: SectionId }
  | { kind: 'width'; id: SectionId }
  /** Hoje: the week as an hour grid (A) or a list per day (B). */
  | { kind: 'week-grid' }
  | { kind: 'favorites' }
  | { kind: 'city' }
  /** Git sync of the vault: opens its own screen. */
  | { kind: 'sync' }
  /** The look of the page: opens the Tema screen (left and right already change the preset). */
  | { kind: 'theme' }
  /** Tema: the preset, with a live preview. */
  | { kind: 'preset' }
  /** Tema: the UI accent colour. */
  | { kind: 'accent' }
  /** Tema: the page background, a two colour gradient or a picture by address. */
  | { kind: 'background' }
  /** Tema: how much the overlays blur what is behind them. */
  | { kind: 'blur' }
  /** Tema: back to the preset as it is. */
  | { kind: 'theme-reset' }
  /** Do dia: how many rotating reads show at once. */
  | { kind: 'rotation' }
  /** A source of Do dia (built-in or extra feed), with its off / fixed / rotating state. */
  | { kind: 'read'; index: number }
  /** Do dia: puts the deleted built-in sources back. */
  | { kind: 'restore' }
  | { kind: 'item'; list: ListName; index: number }
  | { kind: 'add'; list: ListName }
);

const MIN_WIDTH = 2;
const MAX_WIDTH = 12;
const MAX_LIST = 30;
const LIST_LABEL: Record<ListName, { title: string; add: string; hint: string }> = {
  channels: { title: 'CANAIS SEGUIDOS', add: 'Adicionar canal', hint: 'O vídeo mais novo de cada um aparece em Assistir mais tarde, com borda própria. Endereço do canal (@nome ou /channel/UC…).' },
  feeds: { title: 'FEED EXTRA', add: 'Adicionar feed', hint: '' },
};
/** Sections whose options screen has more than the width (no "nothing else" hint). */
const SECTION_OPTIONS: readonly SectionId[] = ['hoje', 'youtube', 'dodia'];

const validUrl = (url: string) => {
  try {
    return ['http:', 'https:'].includes(new URL(url).protocol) && url.length <= 500;
  } catch {
    return false;
  }
};

const listRows = (list: ListName, items: readonly unknown[]): Row[] => {
  const rows: Row[] = [
    ...items.map((_, index): Row => ({ kind: 'item', list, index })),
    ...(items.length < MAX_LIST ? [{ kind: 'add', list } as Row] : []),
  ];
  rows[0] = { ...rows[0]!, zone: { title: LIST_LABEL[list].title, hint: LIST_LABEL[list].hint } };
  return rows;
};

/** Do dia's options: how many rotating reads at once, then the one list of sources, "add feed" and "restore". */
function dailyRows(config: Config): Row[] {
  const hint = `Desligada não é buscada. Fixa aparece sempre (até ${MAX_FIXED}). Em rodízio, ${config.dailyRotation === 1 ? 'uma' : config.dailyRotation} por nova aba.`;
  const sources: Row[] = [
    ...config.daily.map((_, index): Row => ({ kind: 'read', index })),
    ...(config.daily.filter((entry) => entry.url).length < MAX_LIST ? [{ kind: 'add', list: 'feeds' } as Row] : []),
  ];
  sources[0] = { ...sources[0]!, zone: { title: 'FONTES', hint } };
  return [{ kind: 'rotation' }, ...sources, { kind: 'restore' }];
}

function rowsOf(view: View, config: Config): Row[] {
  if (view.kind === 'main') {
    return [
      ...config.sections.map((section, index): Row => ({ kind: 'section', id: section.id, ...(index === 0 ? { zone: { title: 'SEÇÕES' } } : {}) })),
      { kind: 'favorites', zone: { title: 'TOPO', hint: 'Os favoritos são a barra de favoritos do Brave: adicione, renomeie e remova por lá.' } },
      { kind: 'city' },
      { kind: 'theme', zone: { title: 'TEMA', hint: 'As cores e o fundo da página. ← → troca o preset com prévia ao vivo.' } },
      { kind: 'sync', zone: { title: 'SINCRONIA', hint: 'Git do vault com um token só deste repositório, para o PC e o celular.' } },
    ];
  }
  if (view.kind === 'theme') {
    return [
      { kind: 'preset', zone: { title: 'TEMA', hint: 'Os ajustes valem sobre qualquer preset; os demais tons derivam deles.' } },
      { kind: 'accent' },
      { kind: 'background' },
      { kind: 'blur' },
      { kind: 'theme-reset' },
    ];
  }
  if (view.kind === 'section') {
    const week: Row[] = view.id === 'hoje' ? [{ kind: 'week-grid', zone: { title: 'CALENDÁRIO', hint: 'W mostra a semana: uma lista por dia, ou a grade das horas.' } }] : [];
    const channels = view.id === 'youtube' ? listRows('channels', config.channels) : [];
    return [{ kind: 'width', id: view.id }, ...week, ...channels, ...(view.id === 'dodia' ? dailyRows(config) : [])];
  }
  return [];
}

const LEGENDS: Record<Row['kind'] | 'form' | 'city-search' | 'feed' | 'sync-panel' | 'theme-form', Legend> = {
  theme: [
    [['↑', '↓'], 'escolher'],
    [['←', '→'], 'preset'],
    [['Enter'], 'ajustes'],
    [['Esc'], 'fechar'],
  ],
  preset: [
    [['↑', '↓'], 'escolher'],
    [['←', '→'], 'preset'],
    [['Esc'], 'voltar'],
  ],
  accent: [
    [['↑', '↓'], 'escolher'],
    [['Enter'], 'editar'],
    [['X'], 'voltar ao do preset'],
    [['Esc'], 'voltar'],
  ],
  background: [
    [['↑', '↓'], 'escolher'],
    [['Enter'], 'editar'],
    [['X'], 'voltar ao do preset'],
    [['Esc'], 'voltar'],
  ],
  blur: [
    [['↑', '↓'], 'escolher'],
    [['←', '→'], 'desfoque'],
    [['Esc'], 'voltar'],
  ],
  'theme-reset': [
    [['↑', '↓'], 'escolher'],
    [['Enter'], 'restaurar o preset'],
    [['Esc'], 'voltar'],
  ],
  'theme-form': [
    [['Tab'], 'campo'],
    [['Enter'], 'salvar'],
    [['Esc'], 'cancelar'],
  ],
  sync: [
    [['↑', '↓'], 'escolher'],
    [['Enter'], 'abrir'],
    [['Esc'], 'fechar'],
  ],
  'sync-panel': [
    [['Tab'], 'campo ou botão'],
    [['Enter'], 'confirmar'],
    [['Esc'], 'voltar'],
  ],
  rotation: [
    [['↑', '↓'], 'escolher'],
    [['←', '→'], 'quantas'],
    [['Esc'], 'voltar'],
  ],
  read: [
    [['↑', '↓'], 'escolher'],
    [['Espaço'], 'desligada/fixa/rodízio'],
    [['Shift', '↑', '↓'], 'ordem'],
    [['X'], 'excluir'],
    [['Esc'], 'voltar'],
  ],
  restore: [
    [['↑', '↓'], 'escolher'],
    [['Enter'], 'restaurar fontes padrão'],
    [['Esc'], 'voltar'],
  ],
  section: [
    [['↑', '↓'], 'escolher'],
    [['Espaço'], 'liga/desliga'],
    [['Shift', '↑', '↓'], 'ordem'],
    [['Enter'], 'opções'],
    [['Esc'], 'fechar'],
  ],
  width: [
    [['↑', '↓'], 'escolher'],
    [['←', '→'], 'largura'],
    [['Esc'], 'voltar'],
  ],
  favorites: [
    [['↑', '↓'], 'escolher'],
    [['←', '→'], 'quantos'],
    [['Esc'], 'fechar'],
  ],
  city: [
    [['↑', '↓'], 'escolher'],
    [['Enter'], 'buscar cidade'],
    [['X'], 'usar a localização'],
    [['Esc'], 'fechar'],
  ],
  item: [
    [['↑', '↓'], 'escolher'],
    [['Shift', '↑', '↓'], 'ordem'],
    [['Enter'], 'editar'],
    [['X'], 'remover'],
    [['Esc'], 'voltar'],
  ],
  'week-grid': [
    [['↑', '↓'], 'escolher'],
    [['Espaço'], 'lista/grade'],
    [['Esc'], 'voltar'],
  ],
  feed: [
    [['↑', '↓'], 'escolher'],
    [['Espaço'], 'desligada/fixa/rodízio'],
    [['Shift', '↑', '↓'], 'ordem'],
    [['Enter'], 'editar'],
    [['X'], 'excluir'],
    [['Esc'], 'voltar'],
  ],
  add: [
    [['↑', '↓'], 'escolher'],
    [['Enter'], 'adicionar'],
    [['Esc'], 'voltar'],
  ],
  form: [
    [['Tab'], 'campo'],
    [['Enter'], 'salvar'],
    [['Esc'], 'cancelar'],
  ],
  'city-search': [
    [['↑', '↓'], 'escolher'],
    [['Enter'], 'usar esta'],
    [['Esc'], 'voltar'],
  ],
};

interface ConfigOverlayProps {
  config: Config;
  /** Where it opens: the main screen, or straight at the city search (Enter on the weather). */
  at?: 'main' | 'city';
  onSave: (config: Config) => Promise<ActionResult>;
  onClose: () => void;
}

/**
 * The page's config, over the page (opened with `,`). Keyboard first, every
 * key in the legend, and the list scrolls with the selection: sections
 * (on/off, order, width and their own lists), the top bar (how many
 * favorites, the weather's city) and the followed channels. Every change is
 * saved at once (POST /config).
 */
export function ConfigOverlay({ config, at = 'main', onSave, onClose }: ConfigOverlayProps) {
  const cityRow = rowsOf({ kind: 'main' }, config).findIndex((row) => row.kind === 'city');
  const [view, setView] = useState<View>(at === 'city' ? { kind: 'city', back: { kind: 'main' }, at: cityRow } : { kind: 'main' });
  const [selected, setSelected] = useState(at === 'city' ? cityRow : 0);
  const [status, setStatus] = useState<string>();
  const [sync, setSync] = useState<SyncStatus>();
  useEffect(() => {
    if (view.kind === 'main') void fetchSync().then(setSync);
  }, [view.kind]);
  const rows = rowsOf(view, config);
  const row = rows[Math.min(selected, rows.length - 1)];
  const listRef = useRef<HTMLUListElement>(null);

  // The selection never leaves the screen: the list scrolls just enough to show it (with its heading).
  useEffect(() => {
    listRef.current?.querySelector('[data-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [selected, view]);

  const save = (next: Config) => {
    setStatus('salvando…');
    void onSave(next).then((result) => setStatus(result.ok ? 'salvo' : `não salvou: ${result.warnings.join(' ')}`));
  };

  /** Items of a list the form edits: the followed channels, or the extra feeds inside Do dia's single list. */
  const listOf = (list: ListName): readonly object[] => (list === 'feeds' ? config.daily : config.channels);
  const withList = (items: readonly object[]): Config => ({ ...config, channels: items as Config['channels'] });
  /** Do dia: off, fixed, rotating, off... */
  const cycleSource = (index: number) => {
    const entry = config.daily[index];
    const next = entry && cycleState(config, entry.id);
    if (!next) return;
    save(next.config);
    if (next.skippedFixed) setStatus(`no máximo ${MAX_FIXED} fixas: ficou em rodízio`);
  };
  const restore = () => {
    const { config: next, restored } = restoreDefaults(config);
    if (restored === 0) return setStatus('todas as fontes padrão já estão na lista');
    save(next);
    setStatus(`${restored === 1 ? '1 fonte restaurada' : `${restored} fontes restauradas`}`);
  };

  /** Saves a new theme (applied at once: the page shows it before the save returns). */
  const saveTheme = (theme: ThemeSetting) => save({ ...config, theme });
  const changePreset = (delta: number) => {
    const id = PRESET_IDS[(PRESET_IDS.indexOf(config.theme.preset) + delta + PRESET_IDS.length) % PRESET_IDS.length]!;
    const next = withPreset(config.theme, id);
    saveTheme(next.theme);
    if (next.dropped.length > 0) setStatus(`${PRESETS[id].name}: ${next.dropped.join(' e ')} não tem contraste neste preset e voltou ao padrão`);
  };

  const go = (next: View, at = 0) => {
    setView(next);
    setSelected(at);
  };
  const back = () => {
    if (view.kind === 'form' || view.kind === 'city' || view.kind === 'sync' || view.kind === 'theme-form') return go(view.back, view.at);
    if (view.kind === 'theme') return go({ kind: 'main' }, rowsOf({ kind: 'main' }, config).findIndex((candidate) => candidate.kind === 'theme'));
    if (view.kind === 'section') return go({ kind: 'main' }, config.sections.findIndex((section) => section.id === view.id));
    onClose();
  };

  const act = (key: string, shift: boolean): boolean => {
    if (key === 'Escape') return back(), true;
    if (key === 'ArrowDown' || key === 'j' || key === 'ArrowUp' || key === 'k') {
      const delta = key === 'ArrowDown' || key === 'j' ? 1 : -1;
      if (!shift) return setSelected(Math.min(rows.length - 1, Math.max(0, selected + delta))), true;
      if (row?.kind === 'section') {
        const from = config.sections.findIndex((section) => section.id === row.id);
        const to = from + delta;
        if (to < 0 || to >= config.sections.length) return true;
        save({ ...config, sections: moved(config.sections, from, to) });
        setSelected(selected + delta);
      } else if (row?.kind === 'item') {
        const to = row.index + delta;
        if (to < 0 || to >= config.channels.length) return true;
        save(withList(moved(config.channels, row.index, to)));
        setSelected(selected + delta);
      } else if (row?.kind === 'read') {
        const to = row.index + delta;
        if (to < 0 || to >= config.daily.length) return true;
        save({ ...config, daily: moved(config.daily, row.index, to) });
        setSelected(selected + delta);
      }
      return true;
    }
    if (!row) return false;
    if (key === ' ' && row.kind === 'read') return cycleSource(row.index), true;
    if (key === ' ' && row.kind === 'week-grid') return save({ ...config, weekGrid: !config.weekGrid }), true;
    if (key === ' ' && row.kind === 'section') {
      save({ ...config, sections: config.sections.map((section) => (section.id === row.id ? { ...section, active: !section.active } : section)) });
      return true;
    }
    if (key === 'ArrowLeft' || key === 'ArrowRight' || key === 'h' || key === 'l') {
      const delta = key === 'ArrowLeft' || key === 'h' ? -1 : 1;
      if (row.kind === 'width') {
        save({
          ...config,
          sections: config.sections.map((section) =>
            section.id === row.id ? { ...section, width: Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, section.width + delta)) } : section
          ),
        });
        return true;
      }
      if (row.kind === 'favorites') {
        const next = clampFavorites(config.favoritesOnTop + delta);
        if (next !== config.favoritesOnTop) save({ ...config, favoritesOnTop: next });
        return true;
      }
      if (row.kind === 'theme' || row.kind === 'preset') return changePreset(delta), true;
      if (row.kind === 'blur') {
        const current = config.theme.blur ?? 100;
        const next = Math.min(BLUR_MAX, Math.max(BLUR_MIN, current + delta * BLUR_STEP));
        if (next !== current) saveTheme({ ...config.theme, blur: next });
        return true;
      }
      if (row.kind === 'rotation') {
        const next = clampRotation(config.dailyRotation + delta);
        if (next !== config.dailyRotation) save({ ...config, dailyRotation: next });
        return true;
      }
      return false;
    }
    if (key === 'Enter') {
      if (row.kind === 'section') go({ kind: 'section', id: row.id });
      else if (row.kind === 'city') go({ kind: 'city', back: view, at: selected });
      else if (row.kind === 'sync') go({ kind: 'sync', back: view, at: selected });
      else if (row.kind === 'theme') go({ kind: 'theme' });
      else if (row.kind === 'accent' || row.kind === 'background') go({ kind: 'theme-form', field: row.kind, back: view, at: selected });
      else if (row.kind === 'theme-reset') {
        saveTheme({ preset: config.theme.preset });
        setStatus('ajustes removidos: vale o preset');
      }
      else if (row.kind === 'item' || row.kind === 'add') {
        go({ kind: 'form', list: row.list, index: row.kind === 'item' ? row.index : -1, back: view, at: selected });
      } else if (row.kind === 'read') {
        // Only an extra feed has a name and an address to edit; a built-in source has nothing to type.
        if (config.daily[row.index]?.url !== undefined) go({ kind: 'form', list: 'feeds', index: row.index, back: view, at: selected });
      } else if (row.kind === 'restore') restore();
      return true;
    }
    if (key === 'x' || key === 'Delete') {
      if (row.kind === 'item') {
        save(withList(config.channels.filter((_, index) => index !== row.index)));
        setSelected(Math.max(0, selected - (row.index === config.channels.length - 1 ? 1 : 0)));
        return true;
      }
      if (row.kind === 'read') {
        const entry = config.daily[row.index]!;
        save(removeEntry(config, entry.id));
        setSelected(Math.max(0, selected - (row.index === config.daily.length - 1 ? 1 : 0)));
        setStatus(entry.url === undefined ? `${entryName(entry)} excluída: dá para restaurar` : `${entryName(entry)} excluído`);
        return true;
      }
      if (row.kind === 'accent' || row.kind === 'background') {
        const { [row.kind === 'accent' ? 'accent' : 'background']: _dropped, ...rest } = config.theme;
        saveTheme(rest);
        return true;
      }
      if (row.kind === 'city' && config.city) {
        save({ ...config, city: null });
        return true;
      }
    }
    return false;
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (view.kind === 'form' || view.kind === 'city' || view.kind === 'sync' || view.kind === 'theme-form' || event.altKey || event.ctrlKey || event.metaKey || ownedByTarget(event)) return;
      if (act(event.key, event.shiftKey)) event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const legend =
    view.kind === 'form' ? LEGENDS.form : view.kind === 'city' ? LEGENDS['city-search'] : view.kind === 'sync' ? LEGENDS['sync-panel'] : view.kind === 'theme-form' ? LEGENDS['theme-form'] : row ? LEGENDS[row.kind === 'read' && config.daily[row.index]?.url !== undefined ? 'feed' : row.kind] : [];
  const sectionHint = view.kind === 'section' && !SECTION_OPTIONS.includes(view.id) ? 'Esta seção não tem outras opções.' : undefined;

  let body: ReactNode;
  if (view.kind === 'form') {
    body = (
      <ItemForm
        list={view.list}
        initial={view.index >= 0 ? (listOf(view.list)[view.index] as Record<string, string>) : {}}
        onCancel={back}
        onSubmit={(item) => {
          if (view.list === 'feeds') {
            save(saveFeed(config, item as { name: string; url: string }, view.index >= 0 ? config.daily[view.index]?.id : undefined));
          } else {
            const items = listOf(view.list);
            save(withList(view.index >= 0 ? items.map((old, index) => (index === view.index ? item : old)) : [...items, item]));
          }
          go(view.back, view.at);
        }}
      />
    );
  } else if (view.kind === 'theme-form') {
    body = (
      <ThemeForm
        field={view.field}
        theme={config.theme}
        onCancel={back}
        onSubmit={(theme) => {
          saveTheme(theme);
          go(view.back, view.at);
        }}
      />
    );
  } else if (view.kind === 'sync') {
    body = <SyncPanel initial={sync} onCancel={back} />;
  } else if (view.kind === 'city') {
    body = (
      <CitySearch
        current={config.city}
        onCancel={back}
        onPick={(city) => {
          save({ ...config, city });
          go(view.back, view.at);
        }}
      />
    );
  } else {
    body = (
      <ul className="config__rows" ref={listRef}>
        {rows.map((candidate, index) => (
          <li key={`${candidate.kind}-${'id' in candidate ? candidate.id : ''}-${'index' in candidate ? candidate.index : ''}-${'list' in candidate ? candidate.list : ''}`} data-selected={index === selected}>
            {candidate.zone && (
              <span className="config__zone">
                {candidate.zone.title}
                {candidate.zone.hint && <span className="config__hint">{candidate.zone.hint}</span>}
              </span>
            )}
            <ConfigRow
              row={candidate}
              config={config}
              sync={sync}
              selected={index === selected}
              onSelect={() => setSelected(index)}
              onAct={(key) => {
                setSelected(index);
                act(key, false);
              }}
            />
          </li>
        ))}
        {sectionHint && <p className="config__hint config__hint--alone">{sectionHint}</p>}
      </ul>
    );
  }

  return (
    <div className="config" role="dialog" aria-modal="true" aria-label="Configurar a nova aba">
      <div className="config__veil" onClick={onClose} />
      <div className="config__panel">
        <header className="config__header">
          <span className="section-label">CONFIGURAR A NOVA ABA</span>
          {view.kind !== 'main' && (
            <button type="button" className="config__back" onClick={back}>
              ‹ voltar
            </button>
          )}
        </header>

        {body}

        <footer className="config__footer">
          <p className="config__keys keys">
            {legend.map(([keys, label]) => (
              <span key={label}>
                {keys.map((key) => (
                  <kbd key={key}>{key}</kbd>
                ))}{' '}
                {label}
              </span>
            ))}
          </p>
          <span className="config__status" aria-live="polite">
            {status}
          </span>
        </footer>
      </div>
    </div>
  );
}

const shortUrl = (url: string) => url.replace(/^https?:\/\/(www\.)?/, '');
const cityLabel = (city: City) => [city.name, city.region].filter(Boolean).join(', ');

function ConfigRow({ row, config, sync, selected, onSelect, onAct }: { row: Row; config: Config; sync?: SyncStatus; selected: boolean; onSelect: () => void; onAct: (key: string) => void }) {
  const className = `config__row${selected ? ' config__row--selected' : ''}`;
  if (row.kind === 'width') {
    const section = config.sections.find((candidate) => candidate.id === row.id)!;
    return (
      <div className={className} onMouseEnter={onSelect}>
        <span className="config__name">Largura</span>
        <span className="config__width">
          <button type="button" className="config__step" onClick={() => onAct('ArrowLeft')} aria-label="Mais estreita">
            ‹
          </button>
          <span className="config__bar" aria-label={`${section.width} de 12 colunas`}>
            {Array.from({ length: 12 }, (_, index) => (
              <span key={index} className={index < section.width ? 'config__bar-on' : ''} />
            ))}
          </span>
          <span className="config__value">{section.width}/12</span>
          <button type="button" className="config__step" onClick={() => onAct('ArrowRight')} aria-label="Mais larga">
            ›
          </button>
        </span>
      </div>
    );
  }
  if (row.kind === 'section') {
    const section = config.sections.find((candidate) => candidate.id === row.id)!;
    return (
      <div className={`${className}${section.active ? '' : ' config__row--off'}`} onMouseEnter={onSelect}>
        <button type="button" className={`config__switch${section.active ? ' config__switch--on' : ''}`} onClick={() => onAct(' ')} aria-pressed={section.active}>
          <span />
        </button>
        <button type="button" className="config__name config__link" onClick={() => onAct('Enter')}>
          {SECTION_NAMES[section.id]}
        </button>
        <span className="config__value">{section.width}/12</span>
        <span className="config__more">opções ›</span>
      </div>
    );
  }
  if (row.kind === 'favorites') {
    return (
      <div className={className} onMouseEnter={onSelect}>
        <span className="config__name">Favoritos no topo</span>
        <span className="config__width">
          <button type="button" className="config__step" onClick={() => onAct('ArrowLeft')} aria-label="Menos" disabled={config.favoritesOnTop <= FAVORITES_MIN}>
            ‹
          </button>
          <span className="config__value config__value--number">{config.favoritesOnTop}</span>
          <button type="button" className="config__step" onClick={() => onAct('ArrowRight')} aria-label="Mais" disabled={config.favoritesOnTop >= FAVORITES_MAX}>
            ›
          </button>
        </span>
      </div>
    );
  }
  if (row.kind === 'city') {
    return (
      <div className={className} onMouseEnter={onSelect}>
        <span className="config__name config__name--fixed">Cidade do tempo</span>
        <button type="button" className="config__link config__city" onClick={() => onAct('Enter')}>
          {config.city ? cityLabel(config.city) : 'localização do navegador'}
        </button>
        {config.city && (
          <button type="button" className="config__remove" onClick={() => onAct('x')}>
            limpar
          </button>
        )}
      </div>
    );
  }
  if (row.kind === 'theme' || row.kind === 'preset') {
    const preset = PRESETS[config.theme.preset];
    const stepper = row.kind === 'preset';
    return (
      <div className={className} onMouseEnter={onSelect}>
        <span className="config__name config__name--fixed">{stepper ? 'Preset' : 'Tema'}</span>
        <span className="config__width">
          <button type="button" className="config__step" onClick={() => onAct('ArrowLeft')} aria-label="Preset anterior">
            ‹
          </button>
          <span className="config__swatches" aria-hidden="true">
            {PRESET_IDS.map((id) => (
              <span key={id} className={`config__swatch${id === config.theme.preset ? ' config__swatch--on' : ''}`} style={{ background: swatchOf(id) }} />
            ))}
          </span>
          <span className="config__value">{preset.name}</span>
          <button type="button" className="config__step" onClick={() => onAct('ArrowRight')} aria-label="Próximo preset">
            ›
          </button>
        </span>
        {!stepper && (
          <button type="button" className="config__more config__link" onClick={() => onAct('Enter')}>
            ajustes ›
          </button>
        )}
      </div>
    );
  }
  if (row.kind === 'accent' || row.kind === 'background') {
    const custom = row.kind === 'accent' ? config.theme.accent : config.theme.background;
    return (
      <div className={className} onMouseEnter={onSelect}>
        <span className="config__name config__name--fixed">{row.kind === 'accent' ? 'Cor de destaque' : 'Fundo'}</span>
        <span className="config__swatch config__swatch--wide" aria-hidden="true" style={{ background: row.kind === 'accent' ? resolveTokens(config.theme)['color-accent'] : backgroundOf(config.theme) }} />
        <button type="button" className="config__link config__city" onClick={() => onAct('Enter')}>
          {row.kind === 'accent' ? (config.theme.accent ?? 'do preset') : backgroundLabel(config.theme.background)}
        </button>
        {custom && (
          <button type="button" className="config__remove" onClick={() => onAct('x')}>
            limpar
          </button>
        )}
      </div>
    );
  }
  if (row.kind === 'blur') {
    const blur = config.theme.blur ?? 100;
    return (
      <div className={className} onMouseEnter={onSelect}>
        <span className="config__name">Desfoque dos painéis</span>
        <span className="config__width">
          <button type="button" className="config__step" onClick={() => onAct('ArrowLeft')} aria-label="Menos desfoque" disabled={blur <= BLUR_MIN}>
            ‹
          </button>
          <span className="config__value config__value--number">{blur}%</span>
          <button type="button" className="config__step" onClick={() => onAct('ArrowRight')} aria-label="Mais desfoque" disabled={blur >= BLUR_MAX}>
            ›
          </button>
        </span>
      </div>
    );
  }
  if (row.kind === 'theme-reset') {
    const touched = config.theme.accent !== undefined || config.theme.background !== undefined || config.theme.blur !== undefined;
    return (
      <button type="button" className={`${className} config__add`} onMouseEnter={onSelect} onClick={() => onAct('Enter')} disabled={!touched}>
        ↺ Restaurar o preset{touched ? '' : ' (sem ajustes)'}
      </button>
    );
  }
  if (row.kind === 'sync') {
    return (
      <div className={className} onMouseEnter={onSelect}>
        <span className="config__name config__name--fixed">Sincronia git</span>
        <button type="button" className="config__link config__city" onClick={() => onAct('Enter')}>
          {syncSummary(sync)}
        </button>
        <span className="config__more">opções ›</span>
      </div>
    );
  }
  if (row.kind === 'rotation') {
    return (
      <div className={className} onMouseEnter={onSelect}>
        <span className="config__name">Em rodízio ao mesmo tempo</span>
        <span className="config__width">
          <button type="button" className="config__step" onClick={() => onAct('ArrowLeft')} aria-label="Menos" disabled={config.dailyRotation <= MIN_ROTATION}>
            ‹
          </button>
          <span className="config__value config__value--number">{config.dailyRotation}</span>
          <button type="button" className="config__step" onClick={() => onAct('ArrowRight')} aria-label="Mais" disabled={config.dailyRotation >= MAX_ROTATION}>
            ›
          </button>
        </span>
      </div>
    );
  }
  if (row.kind === 'read') {
    const entry = config.daily[row.index]!;
    return (
      <div className={`${className}${entry.state === 'off' ? ' config__row--off' : ''}`} onMouseEnter={onSelect}>
        <StateChip entry={entry} onCycle={() => onAct(' ')} />
        {entry.url !== undefined ? (
          <button type="button" className="config__name config__link" onClick={() => onAct('Enter')}>
            {entryName(entry)}
          </button>
        ) : (
          <span className="config__name">{entryName(entry)}</span>
        )}
        {entry.url !== undefined && <span className="config__url">{shortUrl(entry.url)}</span>}
        <button type="button" className="config__remove" onClick={() => onAct('x')}>
          excluir
        </button>
      </div>
    );
  }
  if (row.kind === 'restore') {
    const missing = missingDefaults(config).length;
    return (
      <button type="button" className={`${className} config__add`} onMouseEnter={onSelect} onClick={() => onAct('Enter')}>
        ↺ Restaurar fontes padrão{missing > 0 ? ` (${missing})` : ''}
      </button>
    );
  }
  if (row.kind === 'week-grid') {
    return (
      <div className={className} onMouseEnter={onSelect}>
        <button type="button" className={`config__switch${config.weekGrid ? ' config__switch--on' : ''}`} onClick={() => onAct(' ')} aria-pressed={config.weekGrid}>
          <span />
        </button>
        <span className="config__name">Semana em grade horária</span>
        <span className="config__value">{config.weekGrid ? 'grade' : 'lista por dia'}</span>
      </div>
    );
  }
  if (row.kind === 'add') {
    return (
      <button type="button" className={`${className} config__add`} onMouseEnter={onSelect} onClick={() => onAct('Enter')}>
        + {LIST_LABEL[row.list].add}
      </button>
    );
  }
  const item = config.channels[row.index] as { url: string };
  return (
    <div className={className} onMouseEnter={onSelect}>
      <button type="button" className="config__name config__link" onClick={() => onAct('Enter')}>
        {shortUrl(item.url)}
      </button>
      <button type="button" className="config__remove" onClick={() => onAct('x')}>
        remover
      </button>
    </div>
  );
}

/** The page gradient of a preset, as a swatch. */
const swatchOf = (id: PresetId) => {
  const t = PRESETS[id].tokens;
  return `linear-gradient(135deg, ${t['page-grad-0']} 0%, ${t['page-grad-3']} 55%, ${t['color-accent']} 55%)`;
};
const backgroundOf = (theme: ThemeSetting) => resolveTokens(theme)['page-background'] ?? `linear-gradient(135deg, ${resolveTokens(theme)['page-grad-0']}, ${resolveTokens(theme)['page-grad-3']})`;
const backgroundLabel = (background?: Background) =>
  !background ? 'do preset' : background.kind === 'gradient' ? `degradê ${background.from} → ${background.to}` : shortUrl(background.url);

/** A preset change keeps the overrides that still read well on it, and says which it dropped. */
function withPreset(theme: ThemeSetting, preset: PresetId): { theme: ThemeSetting; dropped: string[] } {
  let next: ThemeSetting = { ...theme, preset };
  const dropped: string[] = [];
  if (next.accent && themeProblems({ ...next, background: undefined, blur: undefined }).length > 0) {
    const { accent: _accent, ...rest } = next;
    next = rest;
    dropped.push('a cor de destaque');
  }
  if (next.background && themeProblems(next).length > 0) {
    const { background: _background, ...rest } = next;
    next = rest;
    dropped.push('o fundo');
  }
  return { theme: next, dropped };
}

const clock = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const syncSummary = (sync?: SyncStatus) =>
  !sync ? 'indisponível' : !sync.hasToken ? 'sem token' : sync.error ? 'com erro' : sync.lastSync ? `última às ${clock(sync.lastSync)}` : 'ligada';

/**
 * Git sync of the vault: state, the user and token fields, "sync now" and the
 * phone QR Code. The token is write-only (the service never sends it back) and
 * the QR only shows after the explicit button, hides on Esc, after a minute and
 * when this screen closes. The QR box keeps its size so nothing jumps.
 */
function SyncPanel({ initial, onCancel }: { initial?: SyncStatus; onCancel: () => void }) {
  const [status, setStatus] = useState(initial);
  const [user, setUser] = useState(initial?.user ?? '');
  const [token, setToken] = useState('');
  const [message, setMessage] = useState<string>();
  const [qr, setQr] = useState<string>();
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => first.current?.focus(), []);
  useEffect(() => {
    const refresh = () => void fetchSync().then((next) => next && setStatus(next));
    refresh();
    const timer = window.setInterval(refresh, 3000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!qr) return;
    const timer = window.setTimeout(() => setQr(undefined), 60000);
    return () => window.clearTimeout(timer);
  }, [qr]);

  const save = async (event?: FormEvent) => {
    event?.preventDefault();
    const result = await saveSyncCredentials(user.trim(), token.trim());
    if (result.ok) setToken('');
    setMessage(result.ok ? 'Salvo. Sincronizando em instantes.' : (result.reason ?? 'Não salvou.'));
    void fetchSync().then((next) => next && setStatus(next));
  };
  const showQr = async () => {
    const result = await fetchSyncQr();
    if (result.svg) {
      setQr(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(result.svg)}`);
      setMessage(undefined);
    } else setMessage(result.reason ?? 'Não deu para gerar o QR Code.');
  };

  return (
    <form
      className="config__form"
      onSubmit={(event) => void save(event)}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        if (qr) setQr(undefined);
        else onCancel();
      }}
    >
      <span className="config__zone">
        SINCRONIA GIT
        <span className="config__hint">Crie no GitHub um token só deste repositório, com Contents em leitura e escrita.</span>
      </span>
      <div className="config__sync">
        <div className="config__sync-main">
          <dl className="config__sync-state">
            <dt>Token</dt>
            <dd>{status?.hasToken ? 'configurado' : 'não configurado'}</dd>
            <dt>Último sync</dt>
            <dd>{status?.syncing ? 'sincronizando…' : status?.lastSync ? new Date(status.lastSync).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : 'nunca'}</dd>
            <dt>Erro</dt>
            <dd className={status?.error ? 'config__error' : undefined}>{status?.error ?? 'nenhum'}</dd>
          </dl>
          <label className="config__field">
            <span>Usuário do GitHub</span>
            <input ref={first} value={user} maxLength={60} autoComplete="off" onChange={(event) => setUser(event.target.value)} />
          </label>
          <label className="config__field">
            <span>Token</span>
            <input type="password" value={token} autoComplete="off" placeholder={status?.hasToken ? 'deixe vazio para manter o atual' : 'github_pat_…'} onChange={(event) => setToken(event.target.value)} />
          </label>
        </div>
        <div className="config__qr" aria-label="QR Code para o app do celular">
          {qr ? <img src={qr} alt="QR Code com o repositório, o usuário e o token" /> : <span>O QR Code aparece aqui, só depois de você pedir.</span>}
        </div>
      </div>
      <p className="config__error config__sync-message" aria-live="polite">
        {message}
      </p>
      <div className="config__sync-actions">
        <button type="submit" className="config__submit">
          Salvar
        </button>
        <button type="button" className="config__secondary" onClick={() => void syncNow().then(() => setMessage('Sincronizando…'))} disabled={!status?.hasToken}>
          Sincronizar agora
        </button>
        <button type="button" className="config__secondary" onClick={() => void showQr()} disabled={!status?.hasToken}>
          Mostrar QR Code
        </button>
        <button type="button" className="config__secondary" onClick={() => void removeSyncToken().then(() => { setQr(undefined); setMessage('Token removido.'); void fetchSync().then((next) => next && setStatus(next)); })} disabled={!status?.hasToken}>
          Remover token
        </button>
      </div>
    </form>
  );
}

const STATE_LABEL: Record<DailyEntry['state'], string> = { off: 'desligada', fixed: 'fixa', rotating: 'rodízio' };

/** Do dia's three-state switch: off, fixed (every new tab) or rotating (takes turns). A click is Space. */
function StateChip({ entry, onCycle }: { entry: DailyEntry; onCycle: () => void }) {
  return (
    <button type="button" className={`config__state config__state--${entry.state}`} onClick={onCycle} aria-label={`${entryName(entry)}: ${STATE_LABEL[entry.state]}`}>
      {STATE_LABEL[entry.state]}
    </button>
  );
}

/**
 * The weather's city: type a name, pick one of Open-Meteo's matches with
 * ↑/↓ and Enter. With a city set, the first option goes back to the
 * browser's location.
 */
function CitySearch({ current, onPick, onCancel }: { current: City | null; onPick: (city: City | null) => void; onCancel: () => void }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<City[]>();
  const [failed, setFailed] = useState(false);
  const [chosen, setChosen] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);

  useEffect(() => {
    const name = query.trim();
    if (name.length < 2) {
      setResults(undefined);
      return;
    }
    let live = true;
    const timer = window.setTimeout(() => {
      void searchCities(name).then((cities) => {
        if (!live) return;
        setFailed(cities === undefined);
        setResults(cities ?? []);
        setChosen(0);
      });
    }, 300);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [query]);

  const options: { label: string; detail?: string; city: City | null }[] = [
    ...(current ? [{ label: 'Usar a localização do navegador', city: null }] : []),
    ...(results ?? []).map((city) => ({ label: city.name, detail: city.region, city })),
  ];
  const at = Math.min(chosen, options.length - 1);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const option = options[at];
    if (option) onPick(option.city);
  };

  return (
    <form
      className="config__form"
      onSubmit={submit}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          onCancel();
        } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          setChosen(Math.min(options.length - 1, Math.max(0, at + (event.key === 'ArrowDown' ? 1 : -1))));
        }
      }}
    >
      <span className="config__zone">
        CIDADE DO TEMPO
        <span className="config__hint">Agora: {current ? cityLabel(current) : 'a localização do navegador'}.</span>
      </span>
      <label className="config__field">
        <span>Buscar cidade</span>
        <input ref={input} value={query} maxLength={80} placeholder="Santo André" onChange={(event) => setQuery(event.target.value)} />
      </label>
      {failed && <p className="config__error">A busca falhou. Tente de novo em instantes.</p>}
      {results?.length === 0 && !failed && <p className="config__hint">Nenhuma cidade com esse nome.</p>}
      {options.length > 0 && (
        <ul className="config__rows config__rows--flush" role="listbox">
          {options.map((option, index) => (
            <li key={option.city ? `${option.city.lat},${option.city.lon}` : 'browser'}>
              <button
                type="button"
                role="option"
                aria-selected={index === at}
                className={`config__row${index === at ? ' config__row--selected' : ''}`}
                onMouseEnter={() => setChosen(index)}
                onClick={() => onPick(option.city)}
              >
                <span className="config__name">{option.label}</span>
                {option.detail && <span className="config__url">{option.detail}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </form>
  );
}

function ItemForm({
  list,
  initial,
  onSubmit,
  onCancel,
}: {
  list: ListName;
  initial: Record<string, string>;
  onSubmit: (item: { name: string; url: string } | { url: string }) => void;
  onCancel: () => void;
}) {
  const named = list !== 'channels';
  const [name, setName] = useState(initial.name ?? '');
  const [url, setUrl] = useState(initial.url ?? '');
  const [error, setError] = useState<string>();
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => first.current?.focus(), []);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const cleanName = name.trim();
    const cleanUrl = url.trim();
    if (named && (!cleanName || cleanName.length > 40)) return setError('Dê um nome de até 40 letras.');
    if (!validUrl(cleanUrl)) return setError('O endereço precisa começar com https://');
    onSubmit(named ? { name: cleanName, url: cleanUrl } : { url: cleanUrl });
  };

  return (
    <form
      className="config__form"
      onSubmit={submit}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          onCancel();
        }
      }}
    >
      <span className="config__zone">{LIST_LABEL[list].title}</span>
      {named && (
        <label className="config__field">
          <span>Nome</span>
          <input ref={first} value={name} maxLength={40} onChange={(event) => setName(event.target.value)} />
        </label>
      )}
      <label className="config__field">
        <span>Endereço</span>
        <input
          ref={named ? undefined : first}
          value={url}
          inputMode="url"
          placeholder={list === 'channels' ? 'https://www.youtube.com/@canal' : 'https://'}
          onChange={(event) => setUrl(event.target.value)}
        />
      </label>
      {error && <p className="config__error">{error}</p>}
      <button type="submit" className="config__submit">
        Salvar
      </button>
    </form>
  );
}

/** Accent (a colour) or background (two colours for a gradient, or a picture's address), checked for contrast before it is saved. */
function ThemeForm({ field, theme, onSubmit, onCancel }: { field: ThemeField; theme: ThemeSetting; onSubmit: (theme: ThemeSetting) => void; onCancel: () => void }) {
  const tokens = resolveTokens({ preset: theme.preset });
  const [accent, setAccent] = useState(theme.accent ?? tokens['color-accent']!);
  const gradient = theme.background?.kind === 'gradient' ? theme.background : undefined;
  const [from, setFrom] = useState(gradient?.from ?? tokens['page-grad-0']!);
  const [to, setTo] = useState(gradient?.to ?? tokens['page-grad-3']!);
  const [url, setUrl] = useState(theme.background?.kind === 'image' ? theme.background.url : '');
  const [error, setError] = useState<string>();
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => first.current?.focus(), []);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    let next: ThemeSetting;
    if (field === 'accent') {
      if (!isHex(accent.trim())) return setError('Use uma cor no formato #rrggbb.');
      next = { ...theme, accent: accent.trim().toLowerCase() };
    } else if (url.trim()) {
      if (!isImageUrl(url.trim())) return setError('O endereço da imagem precisa começar com https:// e não ter espaços nem aspas.');
      next = { ...theme, background: { kind: 'image', url: url.trim() } };
    } else {
      if (!isHex(from.trim()) || !isHex(to.trim())) return setError('As duas cores do degradê precisam estar no formato #rrggbb.');
      next = { ...theme, background: { kind: 'gradient', from: from.trim().toLowerCase(), to: to.trim().toLowerCase() } };
    }
    const problems = themeProblems(next);
    if (problems.length > 0) return setError(`Essa escolha deixa o texto difícil de ler. ${problems[0]}`);
    onSubmit(next);
  };

  return (
    <form
      className="config__form"
      onSubmit={submit}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          onCancel();
        }
      }}
    >
      <span className="config__zone">{field === 'accent' ? 'COR DE DESTAQUE' : 'FUNDO'}</span>
      {field === 'accent' ? (
        <label className="config__field">
          <span>Cor (#rrggbb)</span>
          <input ref={first} value={accent} maxLength={7} onChange={(event) => setAccent(event.target.value)} />
        </label>
      ) : (
        <>
          <label className="config__field">
            <span>Degradê, de</span>
            <input ref={first} value={from} maxLength={7} onChange={(event) => setFrom(event.target.value)} />
          </label>
          <label className="config__field">
            <span>Degradê, para</span>
            <input value={to} maxLength={7} onChange={(event) => setTo(event.target.value)} />
          </label>
          <label className="config__field">
            <span>Ou uma imagem</span>
            <input value={url} inputMode="url" placeholder="https://… (vale no lugar do degradê)" onChange={(event) => setUrl(event.target.value)} />
          </label>
        </>
      )}
      {error && <p className="config__error">{error}</p>}
      <button type="submit" className="config__submit">
        Salvar
      </button>
    </form>
  );
}
