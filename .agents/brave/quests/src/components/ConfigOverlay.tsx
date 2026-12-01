import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { searchCities, type ActionResult, type City, type Config, type SectionId } from '../flowBrave.ts';
import { SECTION_NAMES } from '../useConfig.ts';
import { clampFavorites, FAVORITES_MAX, FAVORITES_MIN, moved } from '../favorites.ts';
import { ownedByTarget, type Legend } from '../sections.ts';
import { DAILY_SOURCES, MAX_FIXED, toggleFixed, withFeeds } from '../dailyReads.ts';
import './ConfigOverlay.css';

type ListName = 'channels' | 'feeds';
type View =
  | { kind: 'main' }
  | { kind: 'section'; id: SectionId }
  | { kind: 'form'; list: ListName; index: number; back: View; at: number }
  | { kind: 'city'; back: View; at: number };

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
  /** A built-in source of Do dia, with its fixed / rotating switch. */
  | { kind: 'source'; id: string }
  | { kind: 'item'; list: ListName; index: number }
  | { kind: 'add'; list: ListName }
);

const MIN_WIDTH = 2;
const MAX_WIDTH = 12;
const MAX_LIST = 30;
const LIST_LABEL: Record<ListName, { title: string; add: string; hint: string }> = {
  channels: { title: 'CANAIS SEGUIDOS', add: 'Adicionar canal', hint: 'O vídeo mais novo de cada um aparece em Assistir mais tarde, com borda própria. Endereço do canal (@nome ou /channel/UC…).' },
  feeds: { title: 'FEEDS EXTRAS', add: 'Adicionar feed', hint: 'Outros feeds RSS/Atom, com o mesmo interruptor das fontes.' },
};
/** A section's own lists, on its options screen. */
const SECTION_LIST: Partial<Record<SectionId, ListName>> = { dodia: 'feeds' };
/** What a section's options screen says when it has nothing but the width. */
const SECTION_HINT: Partial<Record<SectionId, string>> = { youtube: 'Os canais seguidos ficam na tela principal da config.' };
/** Sections whose options screen has more than the width (no "nothing else" hint). */
const SECTION_OPTIONS: readonly SectionId[] = ['hoje', 'dodia'];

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

function rowsOf(view: View, config: Config): Row[] {
  if (view.kind === 'main') {
    return [
      ...config.sections.map((section, index): Row => ({ kind: 'section', id: section.id, ...(index === 0 ? { zone: { title: 'SEÇÕES' } } : {}) })),
      { kind: 'favorites', zone: { title: 'TOPO', hint: 'Os favoritos são a barra de favoritos do Brave: adicione, renomeie e remova por lá.' } },
      { kind: 'city' },
      ...listRows('channels', config.channels),
    ];
  }
  if (view.kind === 'section') {
    const list = SECTION_LIST[view.id];
    const sources =
      view.id === 'dodia'
        ? DAILY_SOURCES.map((source, index): Row => ({
            kind: 'source',
            id: source.id,
            ...(index === 0 ? { zone: { title: 'FONTES', hint: `As fixas aparecem sempre (até ${MAX_FIXED}). Das em rodízio, uma por nova aba.` } } : {}),
          }))
        : [];
    const week: Row[] = view.id === 'hoje' ? [{ kind: 'week-grid', zone: { title: 'CALENDÁRIO', hint: 'W mostra a semana: uma lista por dia, ou a grade das horas.' } }] : [];
    return [{ kind: 'width', id: view.id }, ...week, ...sources, ...(list ? listRows(list, config[list]) : [])];
  }
  return [];
}

const LEGENDS: Record<Row['kind'] | 'form' | 'city-search' | 'feed', Legend> = {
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
  source: [
    [['↑', '↓'], 'escolher'],
    [['Espaço'], 'fixa/rodízio'],
    [['Esc'], 'voltar'],
  ],
  'week-grid': [
    [['↑', '↓'], 'escolher'],
    [['Espaço'], 'lista/grade'],
    [['Esc'], 'voltar'],
  ],
  feed: [
    [['↑', '↓'], 'escolher'],
    [['Espaço'], 'fixa/rodízio'],
    [['Shift', '↑', '↓'], 'ordem'],
    [['Enter'], 'editar'],
    [['X'], 'remover'],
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

  const listOf = (list: ListName): readonly object[] => config[list];
  const withList = (list: ListName, items: readonly object[]): Config =>
    list === 'feeds' ? withFeeds(config, items as Config['feeds']) : ({ ...config, [list]: items } as Config);
  /** Do dia: flips a source (built-in id or feed URL) between fixed and rotating. */
  const toggleSource = (source: string) => {
    const next = toggleFixed(config, source);
    if (next) save(next);
    else setStatus(`no máximo ${MAX_FIXED} fixas: passe outra para o rodízio antes`);
  };

  const go = (next: View, at = 0) => {
    setView(next);
    setSelected(at);
  };
  const back = () => {
    if (view.kind === 'form' || view.kind === 'city') return go(view.back, view.at);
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
        if (to < 0 || to >= listOf(row.list).length) return true;
        save(withList(row.list, moved(listOf(row.list), row.index, to)));
        setSelected(selected + delta);
      }
      return true;
    }
    if (!row) return false;
    if (key === ' ' && row.kind === 'source') return toggleSource(row.id), true;
    if (key === ' ' && row.kind === 'week-grid') return save({ ...config, weekGrid: !config.weekGrid }), true;
    if (key === ' ' && row.kind === 'item' && row.list === 'feeds') return toggleSource(config.feeds[row.index]!.url), true;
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
      return false;
    }
    if (key === 'Enter') {
      if (row.kind === 'section') go({ kind: 'section', id: row.id });
      else if (row.kind === 'city') go({ kind: 'city', back: view, at: selected });
      else if (row.kind === 'item' || row.kind === 'add') {
        go({ kind: 'form', list: row.list, index: row.kind === 'item' ? row.index : -1, back: view, at: selected });
      }
      return true;
    }
    if (key === 'x' || key === 'Delete') {
      if (row.kind === 'item') {
        save(withList(row.list, listOf(row.list).filter((_, index) => index !== row.index)));
        setSelected(Math.max(0, selected - (row.index === listOf(row.list).length - 1 ? 1 : 0)));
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
      if (view.kind === 'form' || view.kind === 'city' || event.altKey || event.ctrlKey || event.metaKey || ownedByTarget(event)) return;
      if (act(event.key, event.shiftKey)) event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const legend = view.kind === 'form' ? LEGENDS.form : view.kind === 'city' ? LEGENDS['city-search'] : row ? LEGENDS[row.kind === 'item' && row.list === 'feeds' ? 'feed' : row.kind] : [];
  const sectionHint = view.kind === 'section' && !SECTION_LIST[view.id] && !SECTION_OPTIONS.includes(view.id) ? (SECTION_HINT[view.id] ?? 'Esta seção não tem outras opções.') : undefined;

  let body: ReactNode;
  if (view.kind === 'form') {
    body = (
      <ItemForm
        list={view.list}
        initial={view.index >= 0 ? (listOf(view.list)[view.index] as Record<string, string>) : {}}
        onCancel={back}
        onSubmit={(item) => {
          const items = listOf(view.list);
          const next = view.index >= 0 ? items.map((old, index) => (index === view.index ? item : old)) : [...items, item];
          save(withList(view.list, next));
          go(view.back, view.at);
        }}
      />
    );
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

function ConfigRow({ row, config, selected, onSelect, onAct }: { row: Row; config: Config; selected: boolean; onSelect: () => void; onAct: (key: string) => void }) {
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
  if (row.kind === 'source') {
    const fixed = config.dailyFixed.includes(row.id);
    return (
      <div className={className} onMouseEnter={onSelect}>
        <FixedSwitch fixed={fixed} onToggle={() => onAct(' ')} />
        <span className="config__name">{DAILY_SOURCES.find((source) => source.id === row.id)?.name}</span>
        <span className="config__value">{fixed ? 'fixa' : 'rodízio'}</span>
      </div>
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
  const item = config[row.list][row.index] as { name?: string; url: string };
  return (
    <div className={className} onMouseEnter={onSelect}>
      {row.list === 'feeds' && <FixedSwitch fixed={config.dailyFixed.includes(item.url)} onToggle={() => onAct(' ')} />}
      <button type="button" className="config__name config__link" onClick={() => onAct('Enter')}>
        {item.name ?? shortUrl(item.url)}
      </button>
      {item.name && <span className="config__url">{shortUrl(item.url)}</span>}
      <button type="button" className="config__remove" onClick={() => onAct('x')}>
        remover
      </button>
    </div>
  );
}

/** Do dia's binary switch: on = fixed (every new tab), off = rotating. */
function FixedSwitch({ fixed, onToggle }: { fixed: boolean; onToggle: () => void }) {
  return (
    <button type="button" className={`config__switch${fixed ? ' config__switch--on' : ''}`} onClick={onToggle} aria-pressed={fixed} aria-label={fixed ? 'Fixa' : 'Em rodízio'}>
      <span />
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
