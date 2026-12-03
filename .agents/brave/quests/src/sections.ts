/**
 * The contract between the new tab's layout (components/Home.tsx) and its
 * sections (Hoje, Tarefas, Assistir mais tarde, Do dia) and center panel.
 *
 * Each section is a hook that owns its data, its selection and what its keys
 * do, and hands the layout a SectionModel. The layout only knows where
 * sections go (mosaic E, or "one thing now" D), which one has the keyboard
 * and when one expands over the others; it never looks inside one. A new
 * section is a new hook plus an id in the config (config.mjs SECOES).
 */

import type { ReactNode } from 'react';
import type { SectionId } from './flowBrave.ts';

/** Keys of the legend and what they do, as shown under the page. */
export type Legend = [string[], string][];

/** What a key means anywhere on the home screen; each section decides what it does there. */
export type HomeCommand =
  | 'left'
  | 'right'
  | 'up'
  | 'down'
  | 'move-up'
  | 'move-down'
  | 'move-left'
  | 'move-right'
  /** Ctrl+←/→: the period (Hoje's day, week or month; the view on its heading). */
  | 'period-prev'
  | 'period-next'
  | 'open'
  | 'back'
  | 'toggle'
  | 'complete'
  | 'postpone'
  | 'card-notes'
  | 'remove'
  | 'refresh'
  /** V: the next variant, at once. */
  | 'variant'
  /** Shift+V: the "Qual variante?" choice. */
  | 'pick-variant'
  | 'group'
  /** Tab: a local switch (the ghost's ⏳/📅). */
  | 'switch';

export interface SectionModel {
  id: SectionId;
  /** Heading, as on screen ("TAREFAS"). */
  label: string;
  /** Items the keyboard walks with ↑/↓. */
  count: number;
  selected: number;
  select: (index: number) => void;
  /** The whole column. `active`: it has the keyboard (draws the selection). */
  render: (active: boolean) => ReactNode;
  /** One or two lines for D mode's row of summaries. */
  summary: ReactNode;
  /** True when the section used the key; the layout handles the rest (↑/↓, ←/→, Esc). */
  command: (command: HomeCommand) => boolean;
  legend: Legend;
  /** A sub-mode (the ghost, the notes) takes ←/→, Esc and the global keys too. */
  modal?: boolean;
  /** A modal sub-mode that takes the keyboard from wherever it is (the ghost arriving from Tarefas). */
  grab?: boolean;
  /** The heading is selectable (HOJE, TAREFAS): ↑ at the first item lands on it. */
  title?: TitleModel;
  /** Wider than its config width right now (Hoje's week and month), in columns. */
  width?: number;
  /** Told by the layout when the section gains or loses the focus (keyboard or mouse): Do dia pauses its rotation while it has it. */
  setFocus?: (focused: boolean) => void;
}

/** A selectable section heading: what its keys do and its legend. */
export interface TitleModel {
  command: (command: HomeCommand) => boolean;
  legend: Legend;
  /** A click on the heading (the mouse side of its main key). */
  click?: () => void;
}

/** The center of D mode: the mission in focus or the routine block on now. */
export interface CenterModel {
  kind: 'focus' | 'block';
  count: number;
  selected: number;
  select: (index: number) => void;
  render: (active: boolean) => ReactNode;
  command: (command: HomeCommand) => boolean;
  legend: Legend;
}

/**
 * The top bar (weather and the favorites) as a keyboard area: ↑ at the start
 * of a section (or of D mode's center) goes up to it, ↓ or Esc goes back.
 * Like a section, it says what each key does in it.
 */
export interface TopModel {
  /** Items ←/→ walk (the weather, the favorites on show, the "+N"). */
  count: number;
  selected: number;
  select: (index: number) => void;
  /** Where ↑ from a section lands: the first favorite. */
  entry: number;
  render: (active: boolean) => ReactNode;
  /** True when the top used the key; ↓/Esc not used go back to the section. */
  command: (command: HomeCommand) => boolean;
  /** A favorite's shortcut (1-0, Shift+1-0), from anywhere on the home. */
  shortcut: (event: KeyboardEvent) => boolean;
  legend: Legend;
  /** The address bar: Ctrl+L, F6 and Alt+D focus it; while it has the keyboard it owns the legend. */
  address: { focused: boolean; legend: Legend; focus: () => void; blur: () => void };
}

/** Typing fields own every key; buttons only own the keys that press them. */
export function ownedByTarget(event: KeyboardEvent): boolean {
  const target = event.target instanceof HTMLElement ? event.target : null;
  if (target?.closest('input, textarea, select, [contenteditable="true"]')) return true;
  return (event.key === 'Enter' || event.key === ' ') && target?.closest('button, a') != null;
}

export function commandFor(event: KeyboardEvent): HomeCommand | undefined {
  const key = event.key.toLowerCase();
  // Ctrl only walks the period (Ctrl+letters are the browser's, Ctrl+Z is the undo of a screen).
  if (event.ctrlKey) return key === 'arrowleft' ? 'period-prev' : key === 'arrowright' ? 'period-next' : undefined;
  if (key === 'arrowleft' || key === 'h') return event.shiftKey ? 'move-left' : 'left';
  if (key === 'arrowright' || key === 'l') return event.shiftKey ? 'move-right' : 'right';
  if (key === 'arrowup' || key === 'k') return event.shiftKey ? 'move-up' : 'up';
  if (key === 'arrowdown' || key === 'j') return event.shiftKey ? 'move-down' : 'down';
  if (key === 'enter') return 'open';
  if (key === 'escape') return 'back';
  if (key === ' ') return 'toggle';
  if (key === 'tab') return 'switch';
  if (key === 'v' && event.shiftKey) return 'pick-variant';
  return ({ a: 'postpone', i: 'card-notes', r: 'remove', u: 'refresh', c: 'complete', v: 'variant', g: 'group' } as const)[key];
}

/** Keys that mean the same everywhere on the home (outside fields, overlays and local modes). */
export type GlobalAction = 'create' | 'day' | 'week' | 'month' | 'projects' | 'notes' | 'palette';

export function globalFor(event: KeyboardEvent): GlobalAction | undefined {
  // "/" takes Shift on some layouts; the letters only count without it (Shift+letter stays free).
  if (event.key === '/') return 'palette';
  if (event.shiftKey || event.ctrlKey) return undefined;
  return ({ q: 'create', d: 'day', w: 'week', s: 'week', m: 'month', p: 'projects', n: 'notes' } as const)[event.key.toLowerCase()];
}

/** Keys shown on every screen of the home, after the area's own. */
export const GLOBAL_LEGEND: Legend = [
  [['Q'], 'tarefa'],
  [['D', 'W', 'M'], 'dia/semana/mês'],
  [['P'], 'projetos'],
  [['N'], 'notas e recursos'],
  [['/'], 'buscar'],
  [['Ctrl', 'L'], 'endereço'],
  [['1-0'], 'favoritos'],
  [[','], 'config'],
];
