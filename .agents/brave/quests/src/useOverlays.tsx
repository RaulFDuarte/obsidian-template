/**
 * The screens over the page: Projetos (P), Notas e recursos (O) and the
 * palette (/). One at a time; each can hand over to another (the palette opens
 * a note, Projetos opens a mission's note). App renders `element` after the
 * page and pauses the page's keys while `open`.
 *
 * `onOpenProjects`, `onOpenNotes` and `onOpenPalette` are what Home's global
 * keys call.
 */

import { lazy, Suspense, useState } from 'react';
import type { ProjectsTarget } from './components/ProjectsOverlay.tsx';

// Loaded on first use: the editor (CodeMirror) weighs more than the rest of the page, which must open instantly.
const ProjectsOverlay = lazy(() => import('./components/ProjectsOverlay.tsx').then((module) => ({ default: module.ProjectsOverlay })));
const NotesOverlay = lazy(() => import('./components/NotesOverlay.tsx').then((module) => ({ default: module.NotesOverlay })));
const Palette = lazy(() => import('./components/Palette.tsx').then((module) => ({ default: module.Palette })));

type Shown = { kind: 'projects'; at?: ProjectsTarget } | { kind: 'notes'; at?: string } | { kind: 'palette' } | null;

interface OverlaysOptions {
  today: string;
  /** Enter on a mission in Projetos: its group opens with the focus on it. */
  onOpenMission: (id: string, title: string) => void;
  onOpenConfig: () => void;
  /** Projetos wrote something: Hoje and Tarefas may want to reload. */
  onChanged: () => void;
}

export function useOverlays({ today, onOpenMission, onOpenConfig, onChanged }: OverlaysOptions) {
  const [shown, setShown] = useState<Shown>(null);
  const close = () => setShown(null);
  const onOpenProjects = (at?: ProjectsTarget) => setShown({ kind: 'projects', ...(at ? { at } : {}) });
  const onOpenNotes = (at?: string) => setShown({ kind: 'notes', ...(at ? { at } : {}) });
  const onOpenPalette = () => setShown({ kind: 'palette' });

  const screen =
    shown?.kind === 'projects' ? (
      <ProjectsOverlay
        today={today}
        at={shown.at}
        onClose={close}
        onOpenMission={(id, title) => {
          close();
          onOpenMission(id, title);
        }}
        onOpenNote={onOpenNotes}
        onChanged={onChanged}
      />
    ) : shown?.kind === 'notes' ? (
      <NotesOverlay at={shown.at} onOpenTask={(id) => onOpenProjects({ mission: id })} onClose={close} />
    ) : shown?.kind === 'palette' ? (
      <Palette
        onClose={close}
        onOpenProjects={onOpenProjects}
        onOpenNotes={onOpenNotes}
        onOpenConfig={() => {
          close();
          onOpenConfig();
        }}
      />
    ) : null;
  const element = screen && <Suspense fallback={null}>{screen}</Suspense>;

  return { open: shown !== null, element, onOpenProjects, onOpenNotes, onOpenPalette };
}
