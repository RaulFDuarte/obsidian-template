/**
 * The palette (/): one box that finds screens, missions, projects (areas and
 * epics) and notes. ↑↓ choose, Enter goes there, Esc closes. Missions and
 * projects open in Projetos, notes in Notas e recursos.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { Overlay } from './Overlay.tsx';
import { fetchProjects, searchVault, type Projects } from '../vaultApi.ts';
import { allMissions } from '../projects.ts';
import { rankPalette, type PaletteItem } from '../palette.ts';
import { baseName, folderOf } from '../noteText.ts';
import { isHiddenPath } from '../notesTree.ts';
import type { Legend } from '../sections.ts';
import './Palette.css';

interface PaletteProps {
  onClose: () => void;
  onOpenProjects: (target: { mission?: string; area?: string }) => void;
  onOpenNotes: (path?: string) => void;
  onOpenConfig: () => void;
}

const SCREENS: PaletteItem[] = [
  { kind: 'tela', id: 'projetos', label: 'Projetos', hint: 'P' },
  { kind: 'tela', id: 'notas', label: 'Notas e recursos', hint: 'N' },
  { kind: 'tela', id: 'config', label: 'Configurações', hint: ',' },
];

const KIND_LABEL: Record<PaletteItem['kind'], string> = { tela: 'TELA', projeto: 'PROJETO', missao: 'TAREFA', nota: 'NOTA' };

const LEGEND: Legend = [
  [['↑', '↓'], 'escolher'],
  [['Enter'], 'ir'],
  [['Esc'], 'fechar'],
];

/** Areas, epics and open missions of Projetos as palette items. */
export function projectItems(projects: Projects): PaletteItem[] {
  const areas = projects.areas.map((area): PaletteItem => ({ kind: 'projeto', id: area.id, label: area.name || area.title, hint: 'área', area: area.id }));
  const missions = allMissions(projects)
    .filter(({ mission }) => mission.open)
    .map(({ mission, area, parent }): PaletteItem => {
      const epic = mission.children.some((child) => child.kind === 'mission');
      return {
        kind: epic ? 'projeto' : 'missao',
        id: mission.id,
        label: mission.title,
        hint: parent ? `${area.name} › ${parent.title}` : area.name,
        area: area.id,
      };
    });
  return [...areas, ...missions];
}

export function Palette({ onClose, onOpenProjects, onOpenNotes, onOpenConfig }: PaletteProps) {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const [projects, setProjects] = useState<PaletteItem[]>([]);
  const [notes, setNotes] = useState<{ query: string; items: PaletteItem[] }>({ query: '', items: [] });
  const listRef = useRef<HTMLOListElement>(null);

  useEffect(() => void fetchProjects().then((loaded) => loaded && setProjects(projectItems(loaded))), []);

  const trimmed = query.trim();
  useEffect(() => {
    if (!trimmed) return;
    let stale = false;
    const timer = window.setTimeout(
      () =>
        void searchVault(trimmed, 20).then((hits) => {
          if (stale || !hits) return;
          setNotes({
            query: trimmed,
            items: hits
              .filter((hit) => hit.kind !== 'pasta' && !isHiddenPath(hit.path))
              .map((hit) => ({
                kind: 'nota',
                id: hit.path,
                label: hit.kind === 'nota' ? baseName(hit.path) : hit.name,
                hint: hit.byName ? folderOf(hit.path) : (hit.snippets[0]?.text ?? folderOf(hit.path)),
              })),
          });
        }),
      120
    );
    return () => {
      stale = true;
      window.clearTimeout(timer);
    };
  }, [trimmed]);

  const items = useMemo(
    () => rankPalette(trimmed, [...SCREENS, ...projects], notes.query === trimmed ? notes.items : []),
    [trimmed, projects, notes]
  );
  const index = Math.min(selected, Math.max(0, items.length - 1));

  useEffect(() => {
    listRef.current?.children[index]?.scrollIntoView({ block: 'nearest' });
  }, [index]);

  const go = (item: PaletteItem | undefined) => {
    if (!item) return;
    if (item.kind === 'tela') {
      if (item.id === 'projetos') return onOpenProjects({});
      if (item.id === 'notas') return onOpenNotes();
      return onOpenConfig();
    }
    if (item.kind === 'nota') return onOpenNotes(item.id);
    if (item.kind === 'projeto' && item.id === item.area) return onOpenProjects({ area: item.id });
    onOpenProjects({ mission: item.id });
  };

  return (
    <Overlay variant="palette" label="IR PARA" onClose={onClose} legend={LEGEND}>
      <div className="palette">
        <input
          className="palette__input"
          autoFocus
          placeholder="Telas, tarefas, projetos e notas"
          value={query}
          spellCheck={false}
          onChange={(event) => {
            setQuery(event.target.value);
            setSelected(0);
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') setSelected(Math.min(items.length - 1, index + 1));
            else if (event.key === 'ArrowUp') setSelected(Math.max(0, index - 1));
            else if (event.key === 'Enter') go(items[index]);
            else if (event.key === 'Escape') onClose();
            else return;
            event.preventDefault();
          }}
        />
        <ol className="palette__list" ref={listRef}>
          {items.map((item, at) => (
            <li key={`${item.kind}:${item.id}`}>
              <button
                type="button"
                tabIndex={-1}
                className={`palette__item${at === index ? ' palette__item--selected' : ''}`}
                onMouseMove={() => at !== index && setSelected(at)}
                onClick={() => go(item)}
              >
                <span className={`palette__kind palette__kind--${item.kind}`}>{item.kind === 'projeto' && item.hint === 'área' ? 'ÁREA' : KIND_LABEL[item.kind]}</span>
                <span className="palette__label">{item.label}</span>
                {item.hint && item.hint !== 'área' && <span className="palette__hint">{item.hint}</span>}
              </button>
            </li>
          ))}
          {trimmed && items.length === 0 && <li className="palette__empty">{notes.query === trimmed ? 'Nada encontrado.' : 'Buscando…'}</li>}
        </ol>
      </div>
    </Overlay>
  );
}
