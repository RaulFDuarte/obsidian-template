/**
 * The folder tree of Notas e recursos as keyboard rows, in plain TS: which
 * entries show (folders open or closed), where ←/→ go, and the folders to open
 * so a note is in sight.
 */

import type { TreeEntry } from './vaultApi.ts';

export interface TreeRow {
  entry: TreeEntry;
  depth: number;
  /** Folder path above it ("" at the root). */
  parent: string;
  open: boolean;
}

/** The rows on screen: every entry of an open folder, depth first. */
export function treeRows(entries: readonly TreeEntry[], open: ReadonlySet<string>, depth = 0, parent = ''): TreeRow[] {
  return entries.flatMap((entry) => {
    const isOpen = entry.kind === 'pasta' && open.has(entry.path);
    const row: TreeRow = { entry, depth, parent, open: isOpen };
    return isOpen && entry.children ? [row, ...treeRows(entry.children, open, depth + 1, entry.path)] : [row];
  });
}

/** Folders that contain the path, outermost first ("A/B/c.md" → ["A", "A/B"]). */
export function foldersAbove(path: string): string[] {
  const parts = path.split('/').slice(0, -1);
  return parts.map((_, index) => parts.slice(0, index + 1).join('/'));
}

/**
 * ← on a row: an open folder closes; anything else goes to its folder's row
 * (the index to select and the folder to close, if any).
 */
export function treeLeft(rows: readonly TreeRow[], index: number): { select: number; close?: string } {
  const row = rows[index];
  if (!row) return { select: index };
  if (row.open) return { select: index, close: row.entry.path };
  const parent = rows.findIndex((candidate) => candidate.entry.path === row.parent);
  return { select: parent < 0 ? index : parent };
}

/** → on a row: a closed folder opens; an open one goes to its first entry; a file is opened by the caller. */
export function treeRight(rows: readonly TreeRow[], index: number): { select: number; open?: string } | 'file' {
  const row = rows[index];
  if (!row) return { select: index };
  if (row.entry.kind !== 'pasta') return 'file';
  if (!row.open) return { select: index, open: row.entry.path };
  return { select: row.entry.children?.length ? index + 1 : index };
}

/** Every note path of the tree (for the palette's quick list and new-note names). */
export function allNotes(entries: readonly TreeEntry[]): TreeEntry[] {
  return entries.flatMap((entry) => (entry.kind === 'pasta' ? allNotes(entry.children ?? []) : entry.kind === 'nota' ? [entry] : []));
}

/**
 * Where a note typed in the search box is created: as typed when it has a
 * folder ("Recursos/Ideia"), else in `folder` (Obsidian's new file location).
 * Always ends in .md.
 */
export function newNotePath(typed: string, folder: string): string | undefined {
  const clean = typed
    .trim()
    .replace(/[\\:*?"<>|#^[\]]/g, '')
    .replace(/\/+/g, '/')
    .replace(/^\/|\/$/g, '');
  if (!clean || clean.split('/').some((part) => part === '..' || part.startsWith('.'))) return undefined;
  const withExt = /\.md$/i.test(clean) ? clean : `${clean}.md`;
  return clean.includes('/') || !folder ? withExt : `${folder}/${withExt}`;
}

// --- What Notas shows ------------------------------------------------------------------

/** Folders at the vault root that Notas never lists (the vault's working area: tasks, routines, tab-group notes). */
const HIDDEN_ROOTS: readonly string[] = ['Prática'];

/** Whether a path is inside a hidden root folder (or is one). */
export const isHiddenPath = (path: string): boolean => HIDDEN_ROOTS.includes(path.split('/')[0] ?? '');

/** The tree without the hidden root folders (their notes still open by path, e.g. from a task). */
export const visibleTree = (entries: readonly TreeEntry[]): TreeEntry[] => entries.filter((entry) => !isHiddenPath(entry.path));

// --- Free order and place --------------------------------------------------------------

export type MoveAction = 'up' | 'down' | 'out' | 'in';

/** What `POST /vault/mover` takes: the entry, the folder it ends in ("" is the root) and that folder's names in order. */
export interface MovePlan {
  from: string;
  folder: string;
  order: string[];
}

const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1);
const parentOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');

function childrenOf(tree: readonly TreeEntry[], folder: string): readonly TreeEntry[] | undefined {
  if (!folder) return tree;
  for (const entry of tree) {
    if (entry.kind !== 'pasta') continue;
    if (entry.path === folder) return entry.children ?? [];
    if (folder.startsWith(`${entry.path}/`)) {
      const found = childrenOf(entry.children ?? [], folder);
      if (found) return found;
    }
  }
  return undefined;
}

/**
 * Shift+↑↓←→ on an entry of the (unfiltered) tree: ↑↓ swap it with the sibling
 * shown above or below (hidden siblings keep their places), ← takes it out of
 * its folder to just after that folder, → puts it at the end of the folder
 * above it. `undefined` when there is nowhere to go; `{ why }` when the name is
 * taken at the destination (for the notice).
 */
export function planMove(tree: readonly TreeEntry[], path: string, action: MoveAction): MovePlan | { why: string } | undefined {
  const folder = parentOf(path);
  const siblings = childrenOf(tree, folder);
  const name = nameOf(path);
  if (!siblings) return undefined;
  const shown = siblings.filter((entry) => !isHiddenPath(entry.path));
  if (action === 'up' || action === 'down') {
    const names = shown.map((entry) => entry.name);
    const at = names.indexOf(name);
    const swap = names[at + (action === 'up' ? -1 : 1)];
    if (at < 0 || swap === undefined) return undefined;
    const order = siblings.map((entry) => entry.name);
    const a = order.indexOf(name), b = order.indexOf(swap);
    order[a] = swap;
    order[b] = name;
    return { from: path, folder, order };
  }
  if (action === 'out') {
    if (!folder) return undefined;
    const grand = parentOf(folder);
    const uncles = childrenOf(tree, grand) ?? [];
    if (uncles.some((entry) => entry.name === name)) return { why: `Já existe “${name}” em ${grand || 'raiz'}.` };
    const order = uncles.map((entry) => entry.name);
    order.splice(order.indexOf(nameOf(folder)) + 1, 0, name);
    return { from: path, folder: grand, order };
  }
  const above = shown[shown.findIndex((entry) => entry.name === name) - 1];
  if (!above || above.kind !== 'pasta') return undefined;
  if ((above.children ?? []).some((entry) => entry.name === name)) return { why: `Já existe “${name}” em ${above.name}.` };
  return { from: path, folder: above.path, order: [...(above.children ?? []).map((entry) => entry.name), name] };
}
