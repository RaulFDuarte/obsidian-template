/**
 * The contract between the new tab's layout (components/Home.tsx) and its
 * sections (Hoje, Missões, Assistir mais tarde, Do dia) and center panel.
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
  | 'open'
  | 'back'
  | 'toggle'
  | 'postpone'
  | 'notes'
  | 'remove'
  | 'skip'
  | 'refresh'
  | 'schedule'
  | 'variant'
  | 'end'
  | 'group';

export interface SectionModel {
  id: SectionId;
  /** Heading, as on screen ("MISSÕES"). */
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
  /** A sub-mode (the day picker) takes ←/→ and Esc too. */
  modal?: boolean;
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

/** Typing fields own every key; buttons only own the keys that press them. */
export function ownedByTarget(event: KeyboardEvent): boolean {
  const target = event.target instanceof HTMLElement ? event.target : null;
  if (target?.closest('input, textarea, select, [contenteditable="true"]')) return true;
  return (event.key === 'Enter' || event.key === ' ') && target?.closest('button, a') != null;
}

export function commandFor(event: KeyboardEvent): HomeCommand | undefined {
  const key = event.key.toLowerCase();
  if (key === 'arrowleft' || key === 'h') return 'left';
  if (key === 'arrowright' || key === 'l') return 'right';
  if (key === 'arrowup' || key === 'k') return event.shiftKey ? 'move-up' : 'up';
  if (key === 'arrowdown' || key === 'j') return event.shiftKey ? 'move-down' : 'down';
  if (key === 'enter') return 'open';
  if (key === 'escape') return 'back';
  if (key === ' ') return 'toggle';
  return (
    { a: 'postpone', n: 'notes', r: 'remove', p: 'skip', u: 'refresh', c: 'toggle', d: 'schedule', v: 'variant', e: 'end', g: 'group' } as const
  )[key];
}

/** Keys shown on every screen of the home, after the area's own. */
export const GLOBAL_LEGEND: Legend = [
  [['1-9'], 'apps'],
  [[','], 'config'],
];
