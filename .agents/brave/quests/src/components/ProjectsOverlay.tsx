/**
 * Projetos (P): every area on the left, the chosen area's missions on the
 * right (epics open in place), editable where they stand. The data and every
 * write go through the `projetos` source (vaultApi.ts), which speaks of
 * missions with a stable id: nothing here knows where a mission is stored.
 *
 * Keys (also in the legend): ↑↓ walk, ←→ between areas and detail (and fold
 * epics), Enter opens the mission (its tab group and the focus), E edits the
 * text in place, C checks it off (or opens it again), Q creates one here, A
 * schedules (⏳) and Shift+A sets the deadline (📅) on the day strip, X clears
 * the dates, Shift+↑↓ moves it among its siblings, Shift+←→ to the area next
 * door, Del deletes (after a confirmation), N opens its note, F shows done
 * ones. Esc (or P) closes.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Overlay } from './Overlay.tsx';
import { DayStrip, parseMission, segments, type AreaOption } from './tempo/index.ts';
import { fetchProjects, missionAction, readNote, renameEntry, saveDayOrder, type Area, type Mission, type MissionAction, type Projects } from '../vaultApi.ts';
import {
  adjacentArea, createTarget, dayItems, epicsAbove, findMission, isLate, isMission, orderWith, reorderTarget, shortDate, visibleRows, type Row,
} from '../projects.ts';
import { missionNote, folderOf } from '../noteText.ts';
import { ownedByTarget, type Legend } from '../sections.ts';
import './ProjectsOverlay.css';

export interface ProjectsTarget {
  mission?: string;
  area?: string;
}

interface ProjectsOverlayProps {
  today: string;
  /** Open on this mission (its epics unfolded) or area. */
  at?: ProjectsTarget | undefined;
  onClose: () => void;
  /** Enter: the mission's group opens with the focus on it (the same flow as Missões). */
  onOpenMission: (id: string, title: string) => void;
  /** N: the mission's note in Notas e recursos. */
  onOpenNote: (path: string) => void;
  /** Something was written: the page's own sections may want to reload. */
  onChanged?: () => void;
}

type Mode =
  | { kind: 'none' }
  | { kind: 'edit'; id: string; text: string }
  | { kind: 'create'; text: string; target: ReturnType<typeof createTarget> }
  | { kind: 'schedule'; id: string; field: 'date' | 'due' }
  | { kind: 'delete'; id: string };

type NoteInfo = ReturnType<typeof missionNote>;

const STATUS_GLYPH: Record<string, string> = { ' ': '', x: '✓', X: '✓', '-': '✕', '/': '◐', '>': '›', '?': '?' };

const countBelow = (mission: Mission): number => mission.children.reduce((total, child) => total + 1 + (isMission(child) ? countBelow(child) : 0), 0);

export function ProjectsOverlay({ today, at, onClose, onOpenMission, onOpenNote, onChanged }: ProjectsOverlayProps) {
  const [projects, setProjects] = useState<Projects | 'loading' | 'error'>('loading');
  const [areaId, setAreaId] = useState<string>();
  const [pane, setPane] = useState<'areas' | 'detail'>('areas');
  const [selectedId, setSelectedId] = useState<string>();
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [showDone, setShowDone] = useState(false);
  const [mode, setMode] = useState<Mode>({ kind: 'none' });
  const [notice, setNotice] = useState<string>();
  const [notes, setNotes] = useState<ReadonlyMap<string, NoteInfo | null>>(new Map());
  const [busy, setBusy] = useState(false);
  const opened = useRef(false);

  const load = useCallback(async () => {
    const next = await fetchProjects();
    setProjects(next ?? 'error');
    return next;
  }, []);

  // First load: land on the target (a mission from the palette), else on the first area.
  useEffect(() => {
    void load().then((loaded) => {
      if (!loaded || opened.current) return;
      opened.current = true;
      const entry = at?.mission ? findMission(loaded, at.mission) : undefined;
      if (entry) {
        setAreaId(entry.area.id);
        setExpanded(new Set(epicsAbove(loaded, entry.mission.id)));
        setSelectedId(entry.mission.id);
        if (entry.mission.done) setShowDone(true);
        setPane('detail');
        return;
      }
      const area = (at?.area && loaded.areas.find((candidate) => candidate.id === at.area)) || loaded.areas[0];
      setAreaId(area?.id);
      if (at?.area && area) setPane('detail');
    });
  }, [load]); // eslint-disable-line react-hooks/exhaustive-deps

  // Edits made in Obsidian while the screen is open come in when the page gets the focus back.
  useEffect(() => {
    const onFocus = () => void load();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [load]);

  const data = projects === 'loading' || projects === 'error' ? undefined : projects;
  const area: Area | undefined = data?.areas.find((candidate) => candidate.id === areaId) ?? data?.areas[0];
  const rows = useMemo(() => (area ? visibleRows(area, expanded, showDone) : []), [area, expanded, showDone]);
  const index = Math.max(0, rows.findIndex((row) => row.mission.id === selectedId));
  const row: Row | undefined = pane === 'detail' ? rows[index] : undefined;
  const selected = row?.mission;

  // The selected mission's note (tabs and notes of a group), read once per path.
  const notePath = selected?.note;
  useEffect(() => {
    if (!notePath || notes.has(notePath)) return;
    void readNote(notePath).then((note) => setNotes((current) => new Map(current).set(notePath, note ? missionNote(note.text) : null)));
  }, [notePath, notes]);

  const areaOptions = useMemo<AreaOption[]>(
    () =>
      data?.areas.flatMap((candidate) => [
        { id: candidate.id, label: candidate.name },
        ...visibleRows(candidate, new Set(), false)
          .filter((entry) => entry.hasChildren)
          .map((entry) => ({ id: entry.mission.id, label: entry.mission.title, area: candidate.name })),
      ]) ?? [],
    [data]
  );

  /** Runs a write, reloads, and keeps the selection on the mission (by its final id). */
  const run = async (action: MissionAction, then?: (id: string) => void): Promise<boolean> => {
    setBusy(true);
    const result = await missionAction(action);
    setBusy(false);
    if (!result.ok) {
      setNotice(result.conflict ? 'A missão mudou fora daqui. Recarreguei: confira e tente de novo.' : `Não deu: ${result.reason}`);
      await load();
      return false;
    }
    setNotice(undefined);
    await load();
    if (result.id) setSelectedId(result.id);
    then?.(result.id);
    onChanged?.();
    return true;
  };

  const select = (next: number) => {
    const target = rows[Math.max(0, Math.min(rows.length - 1, next))];
    if (target) setSelectedId(target.mission.id);
  };

  const moveArea = (direction: -1 | 1) => {
    if (!data || !area) return;
    const at = data.areas.indexOf(area);
    const next = data.areas[Math.max(0, Math.min(data.areas.length - 1, at + direction))];
    if (next) {
      setAreaId(next.id);
      setSelectedId(undefined);
    }
  };

  const toggleFold = (mission: Mission, open?: boolean) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (open ?? !next.has(mission.id)) next.add(mission.id);
      else next.delete(mission.id);
      return next;
    });

  const openMission = async (mission: Mission) => {
    if (mission.group && mission.note) {
      const note = notes.get(mission.note) ?? (await readNote(mission.note).then((n) => (n ? missionNote(n.text) : null)));
      if (!note?.groupId) return setNotice('Não achei o id do grupo na nota dele.');
      return onOpenMission(note.groupId, mission.title);
    }
    onOpenMission(`t-${mission.id}`, mission.title);
  };

  const startEdit = (mission: Mission) => setMode({ kind: 'edit', id: mission.id, text: mission.group ? mission.title : mission.text });

  const saveEdit = async (mission: Mission, text: string) => {
    const clean = text.replace(/\s+/g, ' ').trim();
    if (!clean || clean === (mission.group ? mission.title : mission.text)) return setMode({ kind: 'none' });
    // A group's name is its note's name: renaming the note renames the group and its link in Projetos.
    if (mission.group && mission.note) {
      const result = await renameEntry(mission.note, `${folderOf(mission.note) ? `${folderOf(mission.note)}/` : ''}${clean}.md`);
      if (!result.ok) return setNotice(`Não deu para renomear: ${result.reason}`);
      setMode({ kind: 'none' });
      setNotes(new Map());
      await load();
      onChanged?.();
      return;
    }
    if (await run({ action: 'editar', id: mission.id, version: mission.version, text: clean })) setMode({ kind: 'none' });
  };

  const create = async (text: string) => {
    if (!area) return;
    const parsed = parseMission(text, { today, areas: areaOptions });
    const title = parsed.title.trim();
    if (!title) return;
    if (mode.kind !== 'create') return;
    const place = parsed.area ? (parsed.area.option.area ? { epic: parsed.area.option.id } : { area: parsed.area.option.id }) : mode.target;
    const ok = await run({
      action: 'criar',
      text: title,
      ...('epic' in place ? { epic: place.epic } : { area: place.area }),
      ...(parsed.scheduled ? { scheduled: parsed.scheduled } : {}),
      ...(parsed.deadline ? { due: parsed.deadline } : {}),
      ...(parsed.time ? { time: parsed.time } : {}),
    });
    if (!ok) return;
    if ('epic' in place) toggleFold({ id: place.epic } as Mission, true);
    if (parsed.area && !parsed.area.option.area) setAreaId(parsed.area.option.id);
    setMode({ ...mode, text: '' });
  };

  // --- Keyboard -------------------------------------------------------------------

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.altKey || event.metaKey || ownedByTarget(event)) return;
      if (mode.kind === 'edit' || mode.kind === 'create' || mode.kind === 'schedule') return;
      const key = event.key;
      const lower = key.toLowerCase();
      const handled = () => event.preventDefault();
      if (mode.kind === 'delete') {
        handled();
        const mission = rows.find((candidate) => candidate.mission.id === mode.id)?.mission;
        if (key === 'Enter' && mission) void run({ action: 'excluir', id: mission.id, version: mission.version }).then(() => setMode({ kind: 'none' }));
        else if (key === 'Escape') setMode({ kind: 'none' });
        return;
      }
      if (key === 'Escape' || lower === 'p') return handled(), onClose();
      if (lower === 'f') return handled(), setShowDone((value) => !value);
      if (!data || !area) return;
      const up = key === 'ArrowUp' || lower === 'k';
      const down = key === 'ArrowDown' || lower === 'j';
      const left = key === 'ArrowLeft' || lower === 'h';
      const right = key === 'ArrowRight' || lower === 'l';
      if (pane === 'areas') {
        if (up || down) return handled(), moveArea(up ? -1 : 1);
        if (right || key === 'Enter') {
          handled();
          setPane('detail');
          if (!rows.some((candidate) => candidate.mission.id === selectedId)) setSelectedId(rows[0]?.mission.id);
          return;
        }
        if (lower === 'q') return handled(), setPane('detail'), setMode({ kind: 'create', text: '', target: { area: area.id } });
        return;
      }
      if (lower === 'q') return handled(), setMode({ kind: 'create', text: '', target: createTarget(area, row) });
      if (!row) {
        if (left) return handled(), setPane('areas');
        return;
      }
      const mission = row.mission;
      if (event.shiftKey && (up || down)) {
        handled();
        const target = reorderTarget(rows, mission.id, up ? -1 : 1);
        if (target) void run({ action: 'reordenar', id: mission.id, version: mission.version, ...target });
        return;
      }
      if (event.shiftKey && (left || right)) {
        handled();
        const next = adjacentArea(data, area.id, left ? -1 : 1);
        if (next) void run({ action: 'mover', id: mission.id, version: mission.version, area: next.id }, () => setAreaId(next.id));
        return;
      }
      if (up) return handled(), select(index - 1);
      if (down) return handled(), select(index + 1);
      if (left) {
        handled();
        if (row.expanded) return toggleFold(mission, false);
        if (row.parent) return setSelectedId(row.parent.id);
        return setPane('areas');
      }
      if (right) {
        handled();
        if (row.hasChildren && !row.expanded) return toggleFold(mission, true);
        if (row.expanded) return select(index + 1);
        return;
      }
      if (key === ' ') return handled(), row.hasChildren && toggleFold(mission);
      if (key === 'Enter') return handled(), void openMission(mission);
      if (lower === 'e' || key === 'F2') return handled(), startEdit(mission);
      if (lower === 'c') return handled(), void run({ action: mission.done ? 'reabrir' : 'concluir', id: mission.id, version: mission.version });
      if (lower === 'a') return handled(), setMode({ kind: 'schedule', id: mission.id, field: event.shiftKey ? 'due' : 'date' });
      if (lower === 'x' && (mission.scheduled || mission.due || mission.time))
        return handled(), void run({ action: 'agendar', id: mission.id, version: mission.version, date: null, due: null, time: null });
      if (lower === 'n' && mission.note) return handled(), onOpenNote(mission.note);
      if (key === 'Delete' || key === 'Backspace') return handled(), setMode({ kind: 'delete', id: mission.id });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // --- Legend ---------------------------------------------------------------------

  const legend: Legend =
    mode.kind === 'edit'
      ? [[['Enter'], 'salvar'], [['Esc'], 'cancelar']]
      : mode.kind === 'create'
        ? [[['Enter'], 'criar'], [['#área'], 'outra área'], [['amanhã', '9h', 'até sexta'], 'datas'], [['Esc'], 'sair']]
        : mode.kind === 'delete'
          ? [[['Enter'], 'excluir'], [['Esc'], 'cancelar']]
          : mode.kind === 'schedule'
            ? [[['←', '→'], 'dia'], [['↓'], 'ordem e hora'], [['Enter'], 'gravar'], [['Esc'], 'cancelar']]
            : pane === 'areas'
              ? [[['↑', '↓'], 'área'], [['→'], 'missões'], [['Q'], 'criar'], [['F'], showDone ? 'esconder feitas' : 'mostrar feitas'], [['Esc'], 'fechar']]
              : [
                  [['↑', '↓'], 'missão'],
                  [['←', '→'], 'épico'],
                  [['Enter'], 'abrir'],
                  [['E'], 'editar'],
                  [['C'], selected?.done ? 'reabrir' : 'concluir'],
                  [['Q'], 'criar aqui'],
                  [['A'], 'agendar'],
                  [['Shift', 'A'], 'prazo'],
                  [['Shift', '↑', '↓'], 'mover'],
                  [['Shift', '←', '→'], 'área'],
                  ...(selected?.note ? ([[['N'], 'nota']] as Legend) : []),
                  [['Del'], 'excluir'],
                  [['F'], showDone ? 'sem feitas' : 'feitas'],
                  [['Esc'], 'fechar'],
                ];

  // --- Drawing ----------------------------------------------------------------------

  const scheduling = mode.kind === 'schedule' ? rows.find((candidate) => candidate.mission.id === mode.id)?.mission : undefined;
  const createAfter = mode.kind === 'create' ? mode.target : undefined;
  const createDepth = createAfter && 'epic' in createAfter ? (rows.find((candidate) => candidate.mission.id === createAfter.epic)?.depth ?? -1) + 1 : 0;
  /** The create line goes after the last row of the epic (or of the area). */
  const createIndex = (() => {
    if (!createAfter) return -1;
    if (!('epic' in createAfter)) return rows.length;
    const at = rows.findIndex((candidate) => candidate.mission.id === createAfter.epic);
    let end = at + 1;
    while (end < rows.length && rows[end]!.depth > rows[at]!.depth) end++;
    return end;
  })();

  const createLine = mode.kind === 'create' && (
    <CreateLine
      key="create"
      depth={createDepth}
      text={mode.text}
      today={today}
      areas={areaOptions}
      where={createAfter && 'epic' in createAfter ? createAfter.title : area?.name ?? ''}
      busy={busy}
      onChange={(text) => setMode({ ...mode, text })}
      onSubmit={(text) => void create(text)}
      onCancel={() => setMode({ kind: 'none' })}
    />
  );

  return (
    <Overlay
      variant="projects"
      label="PROJETOS"
      onClose={onClose}
      legend={legend}
      notice={notice}
      aside={data && <span className="projects__total">{data.areas.reduce((total, candidate) => total + candidate.counts.open, 0)} abertas</span>}
    >
      {projects === 'loading' && <p className="projects__empty">Carregando…</p>}
      {projects === 'error' && <p className="projects__empty">Serviço flow-brave fora do ar.</p>}
      {data && (
        <div className="projects">
          <nav className={`projects__areas${pane === 'areas' ? ' projects__areas--active' : ''}`} aria-label="Áreas">
            {data.areas.map((candidate) => (
              <button
                key={candidate.id}
                type="button"
                className={`projects__area${candidate === area ? ' projects__area--current' : ''}${candidate === area && pane === 'areas' ? ' projects__area--selected' : ''}`}
                onClick={() => {
                  setAreaId(candidate.id);
                  setPane('areas');
                }}
              >
                <span className="projects__area-emoji">{candidate.emoji ?? '·'}</span>
                <span className="projects__area-name">{candidate.name || 'Sem título'}</span>
                <span className="projects__area-count">{candidate.counts.open}</span>
              </button>
            ))}
          </nav>
          <section className="projects__detail" aria-label={area?.name}>
            {area && (
              <header className="projects__head">
                <h2 className="projects__title">
                  {area.emoji && <span className="projects__title-emoji">{area.emoji}</span>}
                  {area.name}
                </h2>
                <span className="projects__counts">
                  {area.counts.open} abertas{area.counts.done ? ` · ${area.counts.done} feitas` : ''}
                </span>
              </header>
            )}
            {mode.kind === 'delete' && (
              <DeleteBar mission={rows.find((candidate) => candidate.mission.id === mode.id)?.mission} />
            )}
            <ol className="projects__rows">
              {rows.map((entry, at) => {
                const isSelected = pane === 'detail' && entry === row && mode.kind !== 'create';
                const note = entry.mission.note ? notes.get(entry.mission.note) : undefined;
                return [
                  at === createIndex && createLine,
                  <MissionRow
                    key={entry.mission.id}
                    row={entry}
                    today={today}
                    selected={isSelected}
                    note={note ?? undefined}
                    editing={mode.kind === 'edit' && mode.id === entry.mission.id ? mode.text : undefined}
                    onEditChange={(text) => setMode({ kind: 'edit', id: entry.mission.id, text })}
                    onEditSave={(text) => void saveEdit(entry.mission, text)}
                    onEditCancel={() => setMode({ kind: 'none' })}
                    onSelect={() => {
                      setPane('detail');
                      setSelectedId(entry.mission.id);
                    }}
                    onFold={() => toggleFold(entry.mission)}
                    onToggleDone={() =>
                      void run({ action: entry.mission.done ? 'reabrir' : 'concluir', id: entry.mission.id, version: entry.mission.version })
                    }
                    onEdit={() => startEdit(entry.mission)}
                    onOpenNote={() => entry.mission.note && onOpenNote(entry.mission.note)}
                    schedule={
                      scheduling === entry.mission && mode.kind === 'schedule' && data ? (
                        <DayStrip
                          value={{
                            date: (mode.field === 'due' ? entry.mission.due : entry.mission.scheduled) ?? today,
                            ...(entry.mission.time && mode.field === 'date' ? { time: entry.mission.time } : {}),
                          }}
                          today={today}
                          subject={entry.mission.title}
                          itemsFor={(date) => dayItems(data, date, entry.mission.id)}
                          onCancel={() => setMode({ kind: 'none' })}
                          onCommit={(result) => {
                            setMode({ kind: 'none' });
                            const items = dayItems(data, result.date, entry.mission.id);
                            void run(
                              mode.field === 'due'
                                ? { action: 'agendar', id: entry.mission.id, version: entry.mission.version, due: result.date }
                                : { action: 'agendar', id: entry.mission.id, version: entry.mission.version, date: result.date, ...(result.time ? { time: result.time } : {}) },
                              (id) => {
                                if (mode.field === 'date' && result.position) void saveDayOrder(result.date, orderWith(items, id, result.position.index));
                              }
                            );
                          }}
                        />
                      ) : undefined
                    }
                  />,
                ];
              })}
              {createIndex === rows.length && createLine}
            </ol>
            {rows.length === 0 && mode.kind !== 'create' && (
              <p className="projects__empty">
                {area?.counts.done && !showDone ? 'Tudo feito aqui. F mostra as feitas, Q cria outra.' : 'Nenhuma missão aqui. Q cria uma.'}
              </p>
            )}
          </section>
        </div>
      )}
    </Overlay>
  );
}

function DeleteBar({ mission }: { mission: Mission | undefined }) {
  if (!mission) return null;
  const below = countBelow(mission);
  return (
    <p className="projects__confirm">
      Excluir “{mission.title}”{below ? ` e ${below} ${below === 1 ? 'item' : 'itens'} abaixo` : ''}? <kbd>Enter</kbd> exclui, <kbd>Esc</kbd> cancela.
    </p>
  );
}

interface MissionRowProps {
  row: Row;
  today: string;
  selected: boolean;
  note: NoteInfo | undefined;
  editing: string | undefined;
  schedule: ReactNode;
  onEditChange: (text: string) => void;
  onEditSave: (text: string) => void;
  onEditCancel: () => void;
  onSelect: () => void;
  onFold: () => void;
  onToggleDone: () => void;
  onEdit: () => void;
  onOpenNote: () => void;
}

function MissionRow({ row, today, selected, note, editing, schedule, onEditChange, onEditSave, onEditCancel, onSelect, onFold, onToggleDone, onEdit, onOpenNote }: MissionRowProps) {
  const { mission } = row;
  const ref = useRef<HTMLLIElement>(null);
  /** Enter or Esc already decided; a blur after that is not a save. */
  const decided = useRef(false);
  if (editing === undefined) decided.current = false;
  useEffect(() => {
    if (selected) ref.current?.scrollIntoView({ block: 'nearest' });
  }, [selected, schedule]);
  const bullets = mission.children.filter((child) => child.kind === 'bullet');
  const glyph = STATUS_GLYPH[mission.status] ?? mission.status;
  return (
    <li
      ref={ref}
      className={`mission-row${selected ? ' mission-row--selected' : ''}${mission.done ? ' mission-row--done' : ''}${row.hasChildren ? ' mission-row--epic' : ''}`}
      style={{ marginLeft: `${row.depth * 1.6}rem` }}
      data-id={mission.id}
      onMouseDown={(event) => {
        if (!(event.target instanceof HTMLInputElement)) onSelect();
      }}
    >
      <div className="mission-row__line">
        <button type="button" className="mission-row__fold" tabIndex={-1} aria-label={row.expanded ? 'recolher' : 'abrir'} onClick={onFold} disabled={!row.hasChildren}>
          {row.hasChildren ? (row.expanded ? '▾' : '▸') : ''}
        </button>
        <button
          type="button"
          tabIndex={-1}
          className={`mission-row__check mission-row__check--${mission.status === ' ' ? 'open' : mission.done ? 'done' : 'other'}`}
          aria-label={mission.done ? 'reabrir' : 'concluir'}
          onClick={onToggleDone}
        >
          {glyph}
        </button>
        {editing !== undefined ? (
          <input
            className="mission-row__input"
            autoFocus
            value={editing}
            onChange={(event) => onEditChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') onEditSave(editing);
              else if (event.key === 'Escape') onEditCancel();
              else return;
              decided.current = true;
              event.preventDefault();
            }}
            onBlur={() => !decided.current && onEditSave(editing)}
          />
        ) : (
          <span className="mission-row__title" onDoubleClick={onEdit}>
            {mission.group && <span className={`mission-row__group mission-row__group--${mission.group.state ?? 'none'}`} title={mission.group.state === 'aberto' ? 'grupo aberto' : 'grupo fechado'} />}
            {mission.title}
          </span>
        )}
        <span className="mission-row__chips">
          {mission.time && <span className="chip">{mission.time}</span>}
          {mission.scheduled && <span className={`chip chip--gold${isLate(mission.scheduled, today) && mission.open ? ' chip--late' : ''}`}>⏳ {shortDate(mission.scheduled, today)}</span>}
          {mission.due && <span className={`chip chip--rose${isLate(mission.due, today) && mission.open ? ' chip--late' : ''}`}>📅 {shortDate(mission.due, today)}</span>}
          {mission.recurring && <span className="chip">🔁</span>}
          {mission.ranking !== undefined && <span className="chip">🏅{mission.ranking}</span>}
          {row.hasChildren && mission.counts && (
            <span className="chip chip--count">
              {mission.counts.done}/{mission.counts.total}
            </span>
          )}
          {note && (note.tabs.length > 0 || note.notes.length > 0) && (
            <span className="mission-row__meta">
              {[note.tabs.length && `${note.tabs.length} ${note.tabs.length === 1 ? 'aba' : 'abas'}`, note.notes.length && `${note.notes.length} ${note.notes.length === 1 ? 'nota' : 'notas'}`]
                .filter(Boolean)
                .join(' · ')}
            </span>
          )}
        </span>
      </div>
      {selected && (mission.details.length > 0 || bullets.length > 0 || (note && (note.tabs.length || note.notes.length)) || mission.note) && (
        <div className="mission-row__more">
          {[...mission.details, ...bullets.map((bullet) => (bullet.kind === 'bullet' ? bullet.text : ''))].map((line, at) => (
            <p key={`d${at}`} className="mission-row__detail">
              {line.replace(/^[-*+]\s+/, '')}
            </p>
          ))}
          {note && note.tabs.length > 0 && (
            <ul className="mission-row__tabs">
              {note.tabs.slice(0, 6).map((tab, at) => (
                <li key={at} title={tab.url}>
                  <span className="mission-row__tab-host">{hostOf(tab.url)}</span> {tab.title || tab.url}
                </li>
              ))}
              {note.tabs.length > 6 && <li className="mission-row__tab-more">+{note.tabs.length - 6} abas</li>}
            </ul>
          )}
          {note && note.notes.length > 0 && (
            <ul className="mission-row__notes">
              {note.notes.slice(-3).map((entry, at) => (
                <li key={at}>
                  <span className="mission-row__note-at">{entry.at.slice(5).replace('-', '/')}</span> {entry.text}
                </li>
              ))}
            </ul>
          )}
          {mission.note && (
            <button type="button" tabIndex={-1} className="mission-row__note-link" onClick={onOpenNote}>
              <kbd>N</kbd> {mission.note.replace(/\.md$/, '')}
            </button>
          )}
        </div>
      )}
      {schedule && <div className="mission-row__schedule">{schedule}</div>}
    </li>
  );
}

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};

interface CreateLineProps {
  depth: number;
  text: string;
  today: string;
  areas: AreaOption[];
  where: string;
  busy: boolean;
  onChange: (text: string) => void;
  onSubmit: (text: string) => void;
  onCancel: () => void;
}

/** The line Q opens: the text with the parser's pieces highlighted, and where it goes. */
function CreateLine({ depth, text, today, areas, where, busy, onChange, onSubmit, onCancel }: CreateLineProps) {
  const parsed = parseMission(text, { today, areas });
  return (
    <li className="mission-row mission-row--create" style={{ marginLeft: `${depth * 1.6}rem` }}>
      <div className="mission-row__line">
        <span className="mission-row__fold" />
        <span className="mission-row__check mission-row__check--open" />
        <span className="create-line">
          <span className="create-line__mirror" aria-hidden="true">
            {segments(text, parsed.tokens).map((segment, at) =>
              segment.token ? (
                <mark key={at} className={`create-line__token create-line__token--${segment.token.kind}`}>
                  {segment.text}
                </mark>
              ) : (
                <span key={at}>{segment.text}</span>
              )
            )}
          </span>
          <input
            className="mission-row__input create-line__input"
            autoFocus
            placeholder={`Nova missão em ${where}`}
            value={text}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') !busy && onSubmit(text);
              else if (event.key === 'Escape') onCancel();
              else return;
              event.preventDefault();
            }}
          />
        </span>
        <span className="mission-row__chips">
          {parsed.time && <span className="chip">{parsed.time}</span>}
          {parsed.scheduled && <span className="chip chip--gold">⏳ {shortDate(parsed.scheduled, today)}</span>}
          {parsed.deadline && <span className="chip chip--rose">📅 {shortDate(parsed.deadline, today)}</span>}
          {parsed.area && <span className="chip chip--teal">{parsed.area.option.area ? `${parsed.area.option.area} › ` : ''}{parsed.area.option.label}</span>}
        </span>
      </div>
    </li>
  );
}
