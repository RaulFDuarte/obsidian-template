import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { ActionResult, Config, SectionId } from '../flowBrave.ts';
import { SECTION_NAMES } from '../useConfig.ts';
import { ownedByTarget, type Legend } from '../sections.ts';
import './ConfigOverlay.css';

type ListName = 'apps' | 'channels' | 'feeds';
type View =
  | { kind: 'main' }
  | { kind: 'section'; id: SectionId }
  | { kind: 'form'; list: ListName; index: number; back: View; at: number };

type Row =
  | { kind: 'section'; id: SectionId }
  | { kind: 'width'; id: SectionId }
  | { kind: 'item'; list: ListName; index: number }
  | { kind: 'add'; list: ListName };

const MIN_WIDTH = 2;
const MAX_WIDTH = 12;
const MAX_LIST = 30;
/** The lists a section's options edit. */
const SECTION_LIST: Partial<Record<SectionId, ListName>> = { youtube: 'channels', dodia: 'feeds' };
const LIST_LABEL: Record<ListName, { title: string; add: string; hint: string }> = {
  apps: { title: 'APPS DO TOPO', add: 'Adicionar app', hint: 'Teclas 1-9, na ordem da lista.' },
  channels: { title: 'CANAIS SEGUIDOS', add: 'Adicionar canal', hint: 'O vídeo mais novo de cada um, com borda própria. Endereço do canal (@nome ou /channel/UC…).' },
  feeds: { title: 'NEWSLETTERS', add: 'Adicionar feed', hint: 'Um feed RSS/Atom por dia, em rodízio. Sem nenhum, a newsletter sai do grupo.' },
};

const validUrl = (url: string) => {
  try {
    return ['http:', 'https:'].includes(new URL(url).protocol) && url.length <= 500;
  } catch {
    return false;
  }
};

const move = <T,>(list: readonly T[], from: number, to: number): T[] => {
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item!);
  return next;
};

function rowsOf(view: View, config: Config): Row[] {
  if (view.kind === 'main') {
    return [
      ...config.sections.map((section): Row => ({ kind: 'section', id: section.id })),
      ...config.apps.map((_, index): Row => ({ kind: 'item', list: 'apps', index })),
      ...(config.apps.length < MAX_LIST ? [{ kind: 'add', list: 'apps' } as Row] : []),
    ];
  }
  if (view.kind === 'section') {
    const list = SECTION_LIST[view.id];
    const items = list ? (list === 'channels' ? config.channels : config.feeds) : [];
    return [
      { kind: 'width', id: view.id },
      ...items.map((_, index): Row => ({ kind: 'item', list: list!, index })),
      ...(list && items.length < MAX_LIST ? [{ kind: 'add', list } as Row] : []),
    ];
  }
  return [];
}

const LEGENDS: Record<Row['kind'] | 'form', Legend> = {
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
  item: [
    [['↑', '↓'], 'escolher'],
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
};

interface ConfigOverlayProps {
  config: Config;
  onSave: (config: Config) => Promise<ActionResult>;
  onClose: () => void;
}

/**
 * The page's config, over the page (opened with `,`). Keyboard only, every
 * key in the legend: sections (on/off, order, width and their own lists)
 * and the top bar's apps. Every change is saved at once (POST /config).
 */
export function ConfigOverlay({ config, onSave, onClose }: ConfigOverlayProps) {
  const [view, setView] = useState<View>({ kind: 'main' });
  const [selected, setSelected] = useState(0);
  const [status, setStatus] = useState<string>();
  const rows = rowsOf(view, config);
  const row = rows[Math.min(selected, rows.length - 1)];

  const save = (next: Config) => {
    setStatus('salvando…');
    void onSave(next).then((result) => setStatus(result.ok ? 'salvo' : `não salvou: ${result.warnings.join(' ')}`));
  };

  const listOf = (list: ListName) => (list === 'apps' ? config.apps : list === 'channels' ? config.channels : config.feeds);
  const withList = (list: ListName, items: readonly object[]): Config =>
    ({ ...config, [list]: items }) as Config;

  const go = (next: View, at = 0) => {
    setView(next);
    setSelected(at);
  };
  const back = () => {
    if (view.kind === 'form') return go(view.back, view.at);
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
        save({ ...config, sections: move(config.sections, from, to) });
        setSelected(selected + delta);
      } else if (row?.kind === 'item') {
        const to = row.index + delta;
        if (to < 0 || to >= listOf(row.list).length) return true;
        save(withList(row.list, move(listOf(row.list), row.index, to)));
        setSelected(selected + delta);
      }
      return true;
    }
    if (!row) return false;
    if (key === ' ' && row.kind === 'section') {
      save({ ...config, sections: config.sections.map((section) => (section.id === row.id ? { ...section, active: !section.active } : section)) });
      return true;
    }
    if ((key === 'ArrowLeft' || key === 'ArrowRight' || key === 'h' || key === 'l') && row.kind === 'width') {
      const delta = key === 'ArrowLeft' || key === 'h' ? -1 : 1;
      save({
        ...config,
        sections: config.sections.map((section) =>
          section.id === row.id ? { ...section, width: Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, section.width + delta)) } : section
        ),
      });
      return true;
    }
    if (key === 'Enter') {
      if (row.kind === 'section') go({ kind: 'section', id: row.id });
      else if (row.kind === 'item' || row.kind === 'add') {
        go({ kind: 'form', list: row.list, index: row.kind === 'item' ? row.index : -1, back: view, at: selected });
      }
      return true;
    }
    if ((key === 'x' || key === 'Delete') && row.kind === 'item') {
      save(withList(row.list, listOf(row.list).filter((_, index) => index !== row.index)));
      setSelected(Math.max(0, selected - (row.index === listOf(row.list).length - 1 ? 1 : 0)));
      return true;
    }
    return false;
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (view.kind === 'form' || event.altKey || event.ctrlKey || event.metaKey || ownedByTarget(event)) return;
      if (act(event.key, event.shiftKey)) event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const legend = view.kind === 'form' ? LEGENDS.form : row ? LEGENDS[row.kind] : [];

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

        {view.kind === 'form' ? (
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
        ) : (
          <ul className="config__rows">
            {rows.map((candidate, index) => {
              const heading =
                view.kind === 'main' && candidate.kind === 'section' && index === 0
                  ? 'SEÇÕES'
                  : (candidate.kind === 'item' || candidate.kind === 'add') && (index === 0 || rows[index - 1]!.kind === 'section' || rows[index - 1]!.kind === 'width')
                    ? LIST_LABEL[candidate.list].title
                    : undefined;
              return (
                <li key={`${candidate.kind}-${'id' in candidate ? candidate.id : ''}-${'index' in candidate ? candidate.index : ''}-${'list' in candidate ? candidate.list : ''}`}>
                  {heading && (
                    <span className="config__zone">
                      {heading}
                      {(candidate.kind === 'item' || candidate.kind === 'add') && <span className="config__hint">{LIST_LABEL[candidate.list].hint}</span>}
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
              );
            })}
            {view.kind === 'section' && !SECTION_LIST[view.id] && <p className="config__hint config__hint--alone">Esta seção não tem outras opções.</p>}
          </ul>
        )}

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

function ConfigRow({ row, config, selected, onSelect, onAct }: { row: Row; config: Config; selected: boolean; onSelect: () => void; onAct: (key: string) => void }) {
  const className = `config__row${selected ? ' config__row--selected' : ''}`;
  if (row.kind === 'section' || row.kind === 'width') {
    const section = config.sections.find((candidate) => candidate.id === row.id)!;
    if (row.kind === 'width') {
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
  if (row.kind === 'add') {
    return (
      <button type="button" className={`${className} config__add`} onMouseEnter={onSelect} onClick={() => onAct('Enter')}>
        + {LIST_LABEL[row.list].add}
      </button>
    );
  }
  const item = (row.list === 'apps' ? config.apps : row.list === 'channels' ? config.channels : config.feeds)[row.index] as { name?: string; url: string };
  return (
    <div className={className} onMouseEnter={onSelect}>
      {row.list === 'apps' && <span className="config__index">{row.index < 9 ? row.index + 1 : ''}</span>}
      <button type="button" className="config__name config__link" onClick={() => onAct('Enter')}>
        {item.name ?? item.url.replace(/^https?:\/\/(www\.)?/, '')}
      </button>
      {item.name && <span className="config__url">{item.url.replace(/^https?:\/\/(www\.)?/, '')}</span>}
      <button type="button" className="config__remove" onClick={() => onAct('x')}>
        remover
      </button>
    </div>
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
