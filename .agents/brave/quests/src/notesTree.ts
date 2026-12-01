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
