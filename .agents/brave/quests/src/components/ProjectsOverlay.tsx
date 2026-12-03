/**
 * Projetos (P): every project (area of the Projetos) on the left, the chosen
 * project's tasks on the right (epics open in place), editable where they
 * stand. The data and every write go through the `projetos` source
 * (vaultApi.ts), which speaks of missions with a stable id: nothing here knows
 * where a mission is stored.
 *
 * Two lists share the screen's look: Projetos and, with A, the Arquivo (the
 * finished projects; another border, read only apart from deleting for good).
 *
 * Keys (also in the legend). In the list of projects: ↑↓ walk, Shift+↑↓ order
 * them, → or Enter open one, Space marks (Ctrl+click too) and G groups the
 * marked ones into a new project, + creates a project, Q a task in it, Del
 * archives a finished project (green), A opens the Arquivo, Esc closes. In a
 * project: ↑↓ walk, ←→ fold epics, Enter opens the mission (its tab group and
 * the focus), E edits in place, C checks it off, Q creates here, D schedules
 * (⏳) and Shift+D sets the deadline (📅), X clears the dates, Shift+↑↓ moves it
 * among its siblings, Shift+→ makes it a subtask of the one above and Shift+←
 * takes it a level up, M moves it to another project or epic, Shift+P makes it
 * a project, Del deletes (after a confirmation), I opens its note, F shows
 * done ones, Esc goes back to the list. Ctrl+Z undoes the last archive,
 * deletion, grouping, promotion or move (snackbar, about 6 s). In the
 * Arquivo: Del deletes for good (Enter twice), Esc goes back.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Overlay } from './Overlay.tsx';
import { Snackbar } from './Snackbar.tsx';
import { DayStrip, parseMission, searchAreas, segments, type AreaOption } from './tempo/index.ts';
import {
  fetchArchive, fetchProjects, missionAction, projectAction, readNote, renameEntry, saveDayOrder, undoAction,
  type Area, type Mission, type MissionAction, type ProjectAction, type Projects,
} from '../vaultApi.ts';
import {
  areaLabel, areaReorderTarget, createTarget, dayItems, epicsAbove, findMission, indentTarget, isLate, isMission, isProjectDone, markedAreas,
  moveTargets, orderWith, outdentTarget, reorderTarget, shortDate, toggleMark, visibleRows, type Row,
} from '../projects.ts';
import { missionNote, folderOf } from '../noteText.ts';
import { ownedByTarget, type Legend } from '../sections.ts';
import { useUndo } from '../useUndo.ts';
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
  /** Enter: the mission's group opens with the focus on it (the same flow as Tarefas). */
  onOpenMission: (id: string, title: string) => void;
  /** I: the mission's note in Notas e recursos. */
  onOpenNote: (path: string) => void;
  /** Something was written: the page's own sections may want to reload. */
  onChanged?: () => void;
}

type View = 'projects' | 'archive';

type Mode =
  | { kind: 'none' }
  | { kind: 'edit'; id: string; text: string }
  | { kind: 'create'; text: string; target: ReturnType<typeof createTarget> }
  | { kind: 'schedule'; id: string; field: 'date' | 'due' }
  /** Deleting a task; in the Arquivo it takes two Enters (`step`). */
  | { kind: 'delete'; id: string; step: 1 | 2 }
  /** Deleting a whole project from the Arquivo, two Enters. */
  | { kind: 'delete-area'; area: string; step: 1 | 2 }
  | { kind: 'move'; id: string; query: string; index: number }
  | { kind: 'new-area'; text: string }
  | { kind: 'group'; text: string };

type NoteInfo = ReturnType<typeof missionNote>;

const STATUS_GLYPH: Record<string, string> = { ' ': '', x: '✓', X: '✓', '-': '✕', '/': '◐', '>': '›', '?': '?' };

const countBelow = (mission: Mission): number => mission.children.reduce((total, child) => total + 1 + (isMission(child) ? countBelow(child) : 0), 0);

const MOVE_RESULTS = 8;

export function ProjectsOverlay({ today, at, onClose, onOpenMission, onOpenNote, onChanged }: ProjectsOverlayProps) {
  const [view, setView] = useState<View>('projects');
  const [projects, setProjects] = useState<Projects | 'loading' | 'error'>('loading');
  const [areaId, setAreaId] = useState<string>();
  const [pane, setPane] = useState<'areas' | 'detail'>('areas');
  const [selectedId, setSelectedId] = useState<string>();
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [marks, setMarks] = useState<ReadonlySet<string>>(new Set());
  const [showDoneChoice, setShowDone] = useState(false);
  const [mode, setMode] = useState<Mode>({ kind: 'none' });
  const [notice, setNotice] = useState<string>();
  const [notes, setNotes] = useState<ReadonlyMap<string, NoteInfo | null>>(new Map());
  const [busy, setBusy] = useState(false);
  const opened = useRef(false);
  const undo = useUndo();
  const archive = view === 'archive';
  const showDone = archive || showDoneChoice;

  const load = useCallback(async () => {
    const next = await (view === 'archive' ? fetchArchive() : fetchProjects());
    setProjects(next ?? 'error');
    return next;
  }, [view]);
  const loadRef = useRef(load);
  loadRef.current = load;

  // First load: land on the target (a mission from the palette), else on the first area.
  useEffect(() => {
    if (opened.current) return;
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

  // Switching list (A, Esc): the other tree, from the top.
  const switchView = (next: View) => {
    undo.clear();
    opened.current = true;
    setView(next);
    setProjects('loading');
    setAreaId(undefined);
    setSelectedId(undefined);
    setExpanded(new Set());
    setMarks(new Set());
    setPane('areas');
    setMode({ kind: 'none' });
    setNotice(undefined);
  };
  const firstLoad = useRef(true);
  useEffect(() => {
    if (firstLoad.current) {
      firstLoad.current = false;
      return;
    }
    void load().then((loaded) => setAreaId(loaded?.areas[0]?.id));
  }, [load]);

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
  const marked = useMemo(() => (data ? markedAreas(data.areas, marks) : []), [data, marks]);

  // The selected mission's note (tabs and notes of a group), read once per path.
  const notePath = selected?.note;
  useEffect(() => {
    if (!notePath || notes.has(notePath)) return;
    void readNote(notePath).then((note) => setNotes((current) => new Map(current).set(notePath, note ? missionNote(note.text) : null)));
  }, [notePath, notes]);

  const areaOptions = useMemo<AreaOption[]>(
    () =>
      data?.areas.flatMap((candidate) => [
        { id: candidate.id, label: areaLabel(candidate) },
        ...visibleRows(candidate, new Set(), false)
          .filter((entry) => entry.hasChildren)
          .map((entry) => ({ id: entry.mission.id, label: entry.mission.title, area: areaLabel(candidate) })),
      ]) ?? [],
    [data]
  );

  /** The undo of a change the service reported with a token: Ctrl+Z or the snackbar's button. */
  const offerUndo = (label: string, token: string | undefined) => {
    if (!token) return;
    undo.push(label, async () => {
      const result = await undoAction(token);
      if (!result.ok) setNotice(`Não deu para desfazer: ${result.reason ?? 'falhou'}`);
      else setNotice(undefined);
      await loadRef.current();
      onChanged?.();
    });
  };

  const failed = async (result: { conflict: boolean; reason: string }) => {
    setNotice(result.conflict ? 'A tarefa mudou fora daqui. Recarreguei: confira e tente de novo.' : `Não deu: ${result.reason}`);
    await load();
    return false;
  };

  /** Runs a write on a mission, reloads, and keeps the selection on it (by its final id). */
  const run = async (action: MissionAction, options: { undo?: string; then?: (id: string, loaded: Projects | undefined) => void } = {}): Promise<boolean> => {
    setBusy(true);
    const result = await missionAction(action);
    setBusy(false);
    if (!result.ok) return failed(result);
    setNotice(undefined);
    const loaded = await load();
    if (result.id) setSelectedId(result.id);
    if (options.undo) offerUndo(options.undo, result.undo);
    options.then?.(result.id, loaded);
    onChanged?.();
    return true;
  };

  /** The same for a whole project (or the Arquivo). */
  const runProject = async (action: ProjectAction, options: { undo?: string; then?: (loaded: Projects | undefined) => void } = {}): Promise<boolean> => {
    setBusy(true);
    const result = await projectAction(action);
    setBusy(false);
    if (!result.ok) return failed(result);
    setNotice(undefined);
    const loaded = await load();
    if (options.undo) offerUndo(options.undo, result.undo);
    options.then?.(loaded);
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
  const unfold = (...ids: string[]) => setExpanded((current) => new Set([...current, ...ids]));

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
    if ('epic' in place) unfold(place.epic);
    if (parsed.area && !parsed.area.option.area) setAreaId(parsed.area.option.id);
    setMode({ ...mode, text: '' });
  };

  /** Starts a new task in the open project (Q, the + button, the empty line at the end). */
  const startCreate = (target: ReturnType<typeof createTarget>) => {
    setPane('detail');
    setMode({ kind: 'create', text: '', target });
  };

  /** Selects the project the service just made (its id is its title), if it shows up. */
  const landOn = (loaded: Projects | undefined, titles: string[]) => {
    const made = loaded?.areas.find((candidate) => titles.includes(candidate.title));
    if (made) {
      setAreaId(made.id);
      setSelectedId(undefined);
      setPane('areas');
    }
  };

  const createArea = async (text: string) => {
    const title = text.replace(/\s+/g, ' ').trim();
    if (!title) return setMode({ kind: 'none' });
    if (await runProject({ action: 'criarArea', title }, { then: (loaded) => landOn(loaded, [title]) })) setMode({ kind: 'none' });
  };

  const groupMarked = async (text: string) => {
    const title = text.replace(/\s+/g, ' ').trim();
    if (!title) return setMode({ kind: 'none' });
    const ok = await runProject(
      { action: 'agrupar', areas: marked.map((candidate) => candidate.id), title },
      { undo: 'Projetos agrupados', then: (loaded) => landOn(loaded, [title]) }
    );
    if (!ok) return;
    setMarks(new Set());
    setMode({ kind: 'none' });
  };

  const promote = async (mission: Mission) => {
    await runProject(
      { action: 'promover', id: mission.id, version: mission.version },
      { undo: 'Tarefa promovida a projeto', then: (loaded) => landOn(loaded, [mission.text, mission.title]) }
    );
  };

  /** Del on a finished project: to the Arquivo. */
  const archiveProject = async (candidate: Area) => {
    if (!isProjectDone(candidate)) return setNotice('Só um projeto com todas as tarefas concluídas vai para o Arquivo.');
    const at = data?.areas.indexOf(candidate) ?? 0;
    const next = data?.areas[at + 1] ?? data?.areas[at - 1];
    await runProject({ action: 'arquivarArea', area: candidate.id }, { undo: 'Projeto arquivado', then: () => next && setAreaId(next.id) });
  };

  const moveTo = async (mission: Mission, option: AreaOption) => {
    setMode({ kind: 'none' });
    await run(
      { action: 'mover', id: mission.id, version: mission.version, ...(option.area === undefined ? { area: option.id } : { epic: option.id }) },
      {
        undo: `Movido para ${option.label}`,
        then: (id, loaded) => {
          const entry = loaded && findMission(loaded, id);
          if (!entry || !loaded) return;
          setAreaId(entry.area.id);
          unfold(...epicsAbove(loaded, id));
        },
      }
    );
  };

  /** Enter in the delete bar. In the Arquivo the first Enter only asks again. */
  const confirmDelete = async () => {
    if (mode.kind === 'delete') {
      const mission = rows.find((candidate) => candidate.mission.id === mode.id)?.mission;
      if (!mission) return setMode({ kind: 'none' });
      if (archive && mode.step === 1) return setMode({ ...mode, step: 2 });
      setMode({ kind: 'none' });
      if (archive) await runProject({ action: 'apagarArquivo', id: mission.id, version: mission.version }, { undo: 'Apagado do Arquivo' });
      else await run({ action: 'excluir', id: mission.id, version: mission.version }, { undo: 'Tarefa excluída' });
    } else if (mode.kind === 'delete-area') {
      if (mode.step === 1) return setMode({ ...mode, step: 2 });
      const target = mode.area;
      setMode({ kind: 'none' });
      await runProject({ action: 'apagarArquivo', area: target }, { undo: 'Apagado do Arquivo' });
    }
  };

  // --- Keyboard -------------------------------------------------------------------

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.altKey || event.metaKey || ownedByTarget(event)) return;
      if (mode.kind === 'edit' || mode.kind === 'create' || mode.kind === 'schedule' || mode.kind === 'move' || mode.kind === 'new-area' || mode.kind === 'group') return;
      const key = event.key;
      const lower = key.toLowerCase();
      const handled = () => event.preventDefault();
      if (mode.kind === 'delete' || mode.kind === 'delete-area') {
        handled();
        if (key === 'Enter') void confirmDelete();
        else if (key === 'Escape') setMode({ kind: 'none' });
        return;
      }
      if (key === 'Escape') {
        handled();
        if (marks.size > 0) setMarks(new Set());
        else if (pane === 'detail') setPane('areas');
        else if (archive) switchView('projects');
        else onClose();
        return;
      }
      if (lower === 'p' && !event.shiftKey) return handled(), onClose();
      if (!archive && lower === 'f') return handled(), setShowDone((value) => !value);
      if (!data) return;
      if (lower === 'a' && !event.shiftKey && !archive) return handled(), switchView('archive');
      if (!area) {
        if (key === '+' && !archive) return handled(), setMode({ kind: 'new-area', text: '' });
        return;
      }
      const up = key === 'ArrowUp' || lower === 'k';
      const down = key === 'ArrowDown' || lower === 'j';
      const left = key === 'ArrowLeft' || lower === 'h';
      const right = key === 'ArrowRight' || lower === 'l';
      if (pane === 'areas') {
        if ((up || down) && event.shiftKey) {
          handled();
          const target = archive ? undefined : areaReorderTarget(data.areas, area.id, up ? -1 : 1);
          if (target) void runProject({ action: 'ordenarArea', area: area.id, ...('before' in target ? { before: target.before } : { after: target.after }) });
          return;
        }
        if (up || down) return handled(), moveArea(up ? -1 : 1);
        if (right || key === 'Enter') {
          handled();
          setPane('detail');
          if (!rows.some((candidate) => candidate.mission.id === selectedId)) setSelectedId(rows[0]?.mission.id);
          return;
        }
        if (archive) {
          if (key === 'Delete' || key === 'Backspace') return handled(), area.id ? setMode({ kind: 'delete-area', area: area.id, step: 1 }) : setNotice('Esta parte não é um projeto: apague as tarefas, uma a uma.');
          return;
        }
        if (key === ' ') return handled(), setMarks((current) => toggleMark(current, area.id));
        if (lower === 'g') {
          handled();
          if (marked.length < 2) return setNotice('Marque dois ou mais projetos com Espaço para agrupar.');
          return setMode({ kind: 'group', text: '' });
        }
        if (key === '+') return handled(), setMode({ kind: 'new-area', text: '' });
        if (lower === 'q') return handled(), startCreate({ area: area.id });
        if (key === 'Delete' || key === 'Backspace') return handled(), void archiveProject(area);
        return;
      }
      if (!archive && lower === 'q') return handled(), startCreate(createTarget(area, row));
      if (!row) {
        if (left) return handled(), setPane('areas');
        return;
      }
      const mission = row.mission;
      if (archive) {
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
        if ((lower === 'i' || key === 'Enter') && mission.note) return handled(), onOpenNote(mission.note);
        if (key === 'Delete' || key === 'Backspace') return handled(), setMode({ kind: 'delete', id: mission.id, step: 1 });
        return;
      }
      if (event.shiftKey && (up || down)) {
        handled();
        const target = reorderTarget(rows, mission.id, up ? -1 : 1);
        if (target) void run({ action: 'reordenar', id: mission.id, version: mission.version, ...target });
        return;
      }
      if (event.shiftKey && right) {
        handled();
        const target = indentTarget(rows, mission.id);
        if (!target) return setNotice('Não há tarefa acima para ser a de cima.');
        void run({ action: 'mover', id: mission.id, version: mission.version, epic: target.epic }, { undo: 'Tarefa indentada', then: () => unfold(target.epic) });
        return;
      }
      if (event.shiftKey && left) {
        handled();
        const target = outdentTarget(rows, mission.id);
        if (!target) return setNotice('Já está no nível de cima. M move para outro projeto.');
        void run({ action: 'mover', id: mission.id, version: mission.version, after: target.after }, { undo: 'Tarefa subiu um nível' });
        return;
      }
      if (event.shiftKey && lower === 'p') return handled(), void promote(mission);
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
      if (lower === 'd') return handled(), setMode({ kind: 'schedule', id: mission.id, field: event.shiftKey ? 'due' : 'date' });
      if (lower === 'm') return handled(), setMode({ kind: 'move', id: mission.id, query: '', index: 0 });
      if (lower === 'x' && (mission.scheduled || mission.due || mission.time))
        return handled(), void run({ action: 'agendar', id: mission.id, version: mission.version, date: null, due: null, time: null });
      if (lower === 'i' && mission.note) return handled(), onOpenNote(mission.note);
      if (key === 'Delete' || key === 'Backspace') return handled(), setMode({ kind: 'delete', id: mission.id, step: 1 });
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
        : mode.kind === 'delete' || mode.kind === 'delete-area'
          ? [[['Enter'], archive ? (mode.step === 1 ? 'continuar' : 'apagar de vez') : 'excluir'], [['Esc'], 'cancelar']]
          : mode.kind === 'schedule'
            ? [[['←', '→'], 'dia'], [['↓'], 'ordem e hora'], [['Enter'], 'gravar'], [['Esc'], 'cancelar']]
            : mode.kind === 'move'
              ? [[['↑', '↓'], 'escolher'], [['Enter'], 'mover'], [['Esc'], 'cancelar']]
              : mode.kind === 'new-area' || mode.kind === 'group'
                ? [[['Enter'], mode.kind === 'group' ? 'agrupar' : 'criar projeto'], [['Esc'], 'cancelar']]
                : archive
                  ? pane === 'areas'
                    ? [[['↑', '↓'], 'projeto'], [['→'], 'tarefas'], [['Del'], 'apagar projeto'], [['P'], 'fechar'], [['Esc'], 'voltar aos projetos']]
                    : [
                        [['↑', '↓'], 'tarefa'],
                        [['←', '→'], 'subtarefas'],
                        ...(selected?.note ? ([[['I'], 'nota']] as Legend) : []),
                        [['Del'], 'apagar'],
                        [['Esc'], 'projetos'],
                      ]
                  : pane === 'areas'
                    ? [
                        [['↑', '↓'], 'projeto'],
                        [['Shift', '↑', '↓'], 'ordenar'],
                        [['→'], 'tarefas'],
                        [['Espaço'], marks.has(area?.id ?? '') ? 'desmarcar' : 'marcar'],
                        ...(marked.length >= 2 ? ([[['G'], 'agrupar']] as Legend) : []),
                        [['+'], 'novo projeto'],
                        [['Q'], 'criar tarefa'],
                        ...(area && isProjectDone(area) ? ([[['Del'], 'arquivar']] as Legend) : []),
                        [['A'], 'arquivo'],
                        [['F'], showDone ? 'esconder feitas' : 'mostrar feitas'],
                        [['Esc'], marks.size ? 'limpar marcas' : 'fechar'],
                      ]
                    : [
                        [['↑', '↓'], 'tarefa'],
                        [['←', '→'], 'subtarefas'],
                        [['Enter'], 'abrir'],
                        [['E'], 'editar'],
                        [['C'], selected?.done ? 'reabrir' : 'concluir'],
                        [['Q'], 'criar aqui'],
                        [['D'], 'agendar'],
                        [['Shift', 'D'], 'prazo'],
                        [['Shift', '↑', '↓'], 'ordem'],
                        [['Shift', '←', '→'], 'nível'],
                        [['M'], 'mover para'],
                        [['Shift', 'P'], 'virar projeto'],
                        ...(selected?.note ? ([[['I'], 'nota']] as Legend) : []),
                        [['Del'], 'excluir'],
                        [['A'], 'arquivo'],
                        [['F'], showDone ? 'sem feitas' : 'feitas'],
                        [['Esc'], 'projetos'],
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
      where={createAfter && 'epic' in createAfter ? createAfter.title : area ? areaLabel(area) : ''}
      busy={busy}
      onChange={(text) => setMode({ ...mode, text })}
      onSubmit={(text) => void create(text)}
      onCancel={() => setMode({ kind: 'none' })}
    />
  );

  const moving = mode.kind === 'move' ? rows.find((candidate) => candidate.mission.id === mode.id)?.mission : undefined;
  const moveOptions = useMemo(() => (moving && data ? moveTargets(data, moving.id) : []), [moving, data]);

  return (
    <>
      <Overlay
        variant={archive ? 'projects overlay--archive' : 'projects'}
        label={archive ? 'ARQUIVO' : 'PROJETOS'}
        onClose={onClose}
        legend={legend}
        notice={notice}
        aside={
          data && (
            <span className="projects__total">
              {archive ? `${data.areas.reduce((total, candidate) => total + candidate.counts.done, 0)} concluídas` : `${data.areas.reduce((total, candidate) => total + candidate.counts.open, 0)} abertas`}
            </span>
          )
        }
      >
        {projects === 'loading' && <p className="projects__empty">Carregando…</p>}
        {projects === 'error' && <p className="projects__empty">Serviço flow-brave fora do ar.</p>}
        {data && (
          <div className="projects">
            <nav className={`projects__areas${pane === 'areas' ? ' projects__areas--active' : ''}`} aria-label="Projetos">
              {data.areas.map((candidate) => {
                const done = !archive && isProjectDone(candidate);
                const isMarked = marks.has(candidate.id);
                return (
                  <button
                    key={candidate.id}
                    type="button"
                    className={`projects__area${candidate === area ? ' projects__area--current' : ''}${candidate === area && pane === 'areas' ? ' projects__area--selected' : ''}${done ? ' projects__area--done' : ''}${isMarked ? ' projects__area--marked' : ''}`}
                    onClick={(event) => {
                      if ((event.ctrlKey || event.metaKey) && !archive) return setMarks((current) => toggleMark(current, candidate.id));
                      setAreaId(candidate.id);
                      setPane('areas');
                    }}
                  >
                    <span className="projects__area-emoji">{isMarked ? '✓' : (candidate.emoji ?? '·')}</span>
                    <span className="projects__area-name">{areaLabel(candidate)}</span>
                    <span className="projects__area-count">{done ? '✓' : archive ? candidate.counts.done : candidate.counts.open}</span>
                    {!archive && candidate.progress && (
                      <>
                        <span className="projects__area-ratio">{candidate.progress.done}/{candidate.progress.total}</span>
                        <span
                          className="projects__area-bar"
                          role="progressbar"
                          aria-label="Progresso"
                          aria-valuemin={0}
                          aria-valuemax={candidate.progress.total}
                          aria-valuenow={candidate.progress.done}
                        >
                          <span className="projects__area-fill" style={{ transform: `scaleX(${candidate.progress.done / candidate.progress.total})` }} />
                        </span>
                      </>
                    )}
                  </button>
                );
              })}
              {!archive && (
                <button type="button" tabIndex={-1} className="projects__new-area" onClick={() => setMode({ kind: 'new-area', text: '' })}>
                  <span className="projects__area-emoji">+</span>
                  <span className="projects__area-name">Novo projeto</span>
                </button>
              )}
            </nav>
            <section className="projects__detail" aria-label={area ? areaLabel(area) : undefined}>
              {(mode.kind === 'new-area' || mode.kind === 'group') && (
                <PromptBar
                  key={mode.kind}
                  label={mode.kind === 'group' ? `Agrupar ${marked.length} projetos em` : 'Novo projeto'}
                  placeholder={mode.kind === 'group' ? 'Título do projeto que reúne os marcados' : 'Nome do projeto (um emoji no começo é bem-vindo)'}
                  text={mode.text}
                  busy={busy}
                  onChange={(text) => setMode({ ...mode, text })}
                  onSubmit={(text) => void (mode.kind === 'group' ? groupMarked(text) : createArea(text))}
                  onCancel={() => setMode({ kind: 'none' })}
                />
              )}
              {area && (
                <header className="projects__head">
                  <h2 className={`projects__title${!archive && isProjectDone(area) ? ' projects__title--done' : ''}`}>
                    {area.emoji && <span className="projects__title-emoji">{area.emoji}</span>}
                    {areaLabel(area)}
                  </h2>
                  <span className="projects__counts">
                    {archive
                      ? `${area.counts.done} concluídas`
                      : `${area.counts.open} abertas${area.counts.done ? ` · ${area.counts.done} feitas` : ''}${isProjectDone(area) ? ' · concluído: Del arquiva' : ''}`}
                  </span>
                  {!archive && (
                    <button type="button" tabIndex={-1} className="projects__add" aria-label="Nova tarefa" title="Nova tarefa (Q)" onClick={() => startCreate(createTarget(area, row))}>
                      +
                    </button>
                  )}
                </header>
              )}
              {mode.kind === 'delete' && <DeleteBar mission={rows.find((candidate) => candidate.mission.id === mode.id)?.mission} archive={archive} step={mode.step} />}
              {mode.kind === 'delete-area' && <DeleteAreaBar area={data.areas.find((candidate) => candidate.id === mode.area)} step={mode.step} />}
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
                      readOnly={archive}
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
                      picker={
                        moving === entry.mission && mode.kind === 'move' ? (
                          <MovePicker
                            options={moveOptions}
                            query={mode.query}
                            index={mode.index}
                            onChange={(query, index) => setMode({ ...mode, query, index })}
                            onPick={(option) => void moveTo(entry.mission, option)}
                            onCancel={() => setMode({ kind: 'none' })}
                          />
                        ) : undefined
                      }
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
                                {
                                  then: (id) => {
                                    if (mode.field === 'date' && result.position) void saveDayOrder(result.date, orderWith(items, id, result.position.index));
                                  },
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
                {!archive && area && mode.kind !== 'create' && (
                  <li className="mission-row mission-row--ghost">
                    <button type="button" tabIndex={-1} className="mission-row__line mission-row__ghost" onClick={() => startCreate(createTarget(area, undefined))}>
                      <span className="mission-row__fold" />
                      <span className="mission-row__check mission-row__check--open" />
                      <span className="mission-row__ghost-text">Nova tarefa</span>
                    </button>
                  </li>
                )}
              </ol>
              {rows.length === 0 && mode.kind !== 'create' && (
                <p className="projects__empty">
                  {archive
                    ? 'Nada arquivado aqui.'
                    : area?.counts.done && !showDone
                      ? 'Tudo feito aqui. F mostra as feitas, Q cria outra.'
                      : 'Nenhuma tarefa aqui. Q cria uma.'}
                </p>
              )}
            </section>
          </div>
        )}
      </Overlay>
      <Snackbar pending={undo.pending} onUndo={undo.run} ms={undo.ms} />
    </>
  );
}

function DeleteBar({ mission, archive, step }: { mission: Mission | undefined; archive: boolean; step: 1 | 2 }) {
  if (!mission) return null;
  const below = countBelow(mission);
  const what = `“${mission.title}”${below ? ` e ${below} ${below === 1 ? 'item' : 'itens'} abaixo` : ''}`;
  if (archive) return <ArchiveDeleteBar what={what} step={step} />;
  return (
    <p className="projects__confirm">
      Excluir {what}? <kbd>Enter</kbd> exclui, <kbd>Esc</kbd> cancela.
    </p>
  );
}

function DeleteAreaBar({ area, step }: { area: Area | undefined; step: 1 | 2 }) {
  if (!area) return null;
  return <ArchiveDeleteBar what={`o projeto “${areaLabel(area)}” com ${area.counts.total} ${area.counts.total === 1 ? 'tarefa' : 'tarefas'}`} step={step} />;
}

/** Deleting from the Arquivo is for good: two Enters, the second one saying so. */
function ArchiveDeleteBar({ what, step }: { what: string; step: 1 | 2 }) {
  return (
    <p className={`projects__confirm${step === 2 ? ' projects__confirm--final' : ''}`}>
      {step === 1 ? (
        <>
          Apagar {what} do Arquivo? <kbd>Enter</kbd> continua, <kbd>Esc</kbd> cancela.
        </>
      ) : (
        <>
          Apagar {what} <strong>de vez</strong>? Não há como achar de novo, só o <kbd>Ctrl</kbd>+<kbd>Z</kbd> logo depois. <kbd>Enter</kbd> apaga, <kbd>Esc</kbd> cancela.
        </>
      )}
    </p>
  );
}

interface PromptBarProps {
  label: string;
  placeholder: string;
  text: string;
  busy: boolean;
  onChange: (text: string) => void;
  onSubmit: (text: string) => void;
  onCancel: () => void;
}

/** One line over the project's detail: a name for a new project, or for the one that groups the marked ones. */
function PromptBar({ label, placeholder, text, busy, onChange, onSubmit, onCancel }: PromptBarProps) {
  return (
    <div className="projects__prompt">
      <span className="projects__prompt-label">{label}</span>
      <input
        className="mission-row__input"
        autoFocus
        value={text}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') !busy && onSubmit(text);
          else if (event.key === 'Escape') onCancel();
          else return;
          event.preventDefault();
        }}
      />
    </div>
  );
}

interface MovePickerProps {
  options: AreaOption[];
  query: string;
  index: number;
  onChange: (query: string, index: number) => void;
  onPick: (option: AreaOption) => void;
  onCancel: () => void;
}

/** M: "mover para…", a search over every project and epic (the same approximate search as the creator's #área). */
function MovePicker({ options, query, index, onChange, onPick, onCancel }: MovePickerProps) {
  const results = query.trim() ? searchAreas(query, options, MOVE_RESULTS).map((match) => match.option) : options.slice(0, 40);
  const current = Math.min(index, Math.max(0, results.length - 1));
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [current, query]);
  return (
    <div className="move-picker">
      <input
        className="mission-row__input"
        autoFocus
        value={query}
        placeholder="Mover para… (projeto ou épico)"
        onChange={(event) => onChange(event.target.value, 0)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || (event.key === 'j' && event.ctrlKey)) onChange(query, Math.min(results.length - 1, current + 1));
          else if (event.key === 'ArrowUp' || (event.key === 'k' && event.ctrlKey)) onChange(query, Math.max(0, current - 1));
          else if (event.key === 'Enter') {
            const option = results[current];
            if (option) onPick(option);
          } else if (event.key === 'Escape') onCancel();
          else return;
          event.preventDefault();
        }}
      />
      <ul ref={list} className="move-picker__list" role="listbox">
        {results.length === 0 && <li className="move-picker__none">Nada com esse nome.</li>}
        {results.map((option, at) => (
          <li
            key={option.id}
            role="option"
            aria-selected={at === current}
            className={`move-picker__option${at === current ? ' move-picker__option--current' : ''}${option.area === undefined ? '' : ' move-picker__option--epic'}`}
            onMouseDown={(event) => {
              event.preventDefault();
              onPick(option);
            }}
          >
            {option.area !== undefined && <span className="move-picker__area">{option.area} ›</span>}
            {option.label}
          </li>
        ))}
      </ul>
    </div>
  );
}

interface MissionRowProps {
  row: Row;
  today: string;
  selected: boolean;
  /** The Arquivo: nothing to check off or edit. */
  readOnly: boolean;
  note: NoteInfo | undefined;
  editing: string | undefined;
  schedule: ReactNode;
  /** M: the "mover para…" search under the row. */
  picker: ReactNode;
  onEditChange: (text: string) => void;
  onEditSave: (text: string) => void;
  onEditCancel: () => void;
  onSelect: () => void;
  onFold: () => void;
  onToggleDone: () => void;
  onEdit: () => void;
  onOpenNote: () => void;
}

function MissionRow({ row, today, selected, readOnly, note, editing, schedule, picker, onEditChange, onEditSave, onEditCancel, onSelect, onFold, onToggleDone, onEdit, onOpenNote }: MissionRowProps) {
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
          disabled={readOnly}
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
          <span className="mission-row__title" onDoubleClick={readOnly ? undefined : onEdit}>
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
              <kbd>I</kbd> {mission.note.replace(/\.md$/, '')}
            </button>
          )}
        </div>
      )}
      {schedule && <div className="mission-row__schedule">{schedule}</div>}
      {picker && <div className="mission-row__schedule">{picker}</div>}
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
  const ref = useRef<HTMLLIElement>(null);
  // The new line sits at the end of the list, which grows under it as tasks are created: after every render, keep all of it
  // in view (never half under the legend). `nearest` does nothing when it already is.
  useEffect(() => {
    ref.current?.scrollIntoView({ block: 'nearest' });
  });
  return (
    <li ref={ref} className="mission-row mission-row--create" style={{ marginLeft: `${depth * 1.6}rem` }}>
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
            placeholder={`Nova tarefa em ${where}`}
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
