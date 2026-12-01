/**
 * The Brave bookmarks bar as the top bar's favorites (permission
 * `bookmarks`; rules in favorites.ts). Follows every change made in the
 * browser, moves bookmarks when the top bar reorders them, and moves the old
 * config apps onto the bar once.
 */

import { useCallback, useEffect, useState } from 'react';
import { appsToMigrate, barMove, favoritesOf, type BarNode, type Favorite } from './favorites.ts';

/** The part of chrome.bookmarks this page uses. */
interface TreeNode extends BarNode {
  folderType?: string;
  children?: TreeNode[];
}
interface BookmarkEvent {
  addListener: (listener: () => void) => void;
  removeListener: (listener: () => void) => void;
}
interface BookmarksApi {
  getTree: () => Promise<TreeNode[]>;
  getChildren: (id: string) => Promise<BarNode[]>;
  move: (id: string, destination: { parentId: string; index: number }) => Promise<unknown>;
  create: (bookmark: { parentId: string; title: string; url: string }) => Promise<unknown>;
  onCreated: BookmarkEvent;
  onRemoved: BookmarkEvent;
  onChanged: BookmarkEvent;
  onMoved: BookmarkEvent;
  onChildrenReordered: BookmarkEvent;
  onImportEnded: BookmarkEvent;
}

const bookmarksApi = (): BookmarksApi | undefined =>
  (globalThis as { chrome?: { bookmarks?: BookmarksApi } }).chrome?.bookmarks;

/** The bookmarks bar folder: tagged as such on newer Chromium, else the root's first child (id "1"). */
async function barFolder(api: BookmarksApi): Promise<string | undefined> {
  const [root] = await api.getTree();
  const children = root?.children ?? [];
  return (children.find((node) => node.folderType === 'bookmarks-bar') ?? children[0])?.id;
}

export interface Favorites {
  /** The bar's links in order; empty while loading or outside the extension. */
  favorites: Favorite[];
  /** Moves favorite `from` to position `to`, on the bar itself. */
  move: (from: number, to: number) => void;
  /** Adds the apps not on the bar yet to its end. False when the bar can't be written. */
  migrate: (apps: readonly { name: string; url: string }[]) => Promise<boolean>;
}

export function useFavorites(): Favorites {
  const [bar, setBar] = useState<{ parentId: string; children: BarNode[] }>();

  const load = useCallback(async () => {
    const api = bookmarksApi();
    if (!api) return;
    try {
      const parentId = await barFolder(api);
      if (parentId) setBar({ parentId, children: await api.getChildren(parentId) });
    } catch {
      // keep what is on screen
    }
  }, []);

  useEffect(() => {
    const api = bookmarksApi();
    if (!api) return;
    void load();
    const onChange = () => void load();
    const events = [api.onCreated, api.onRemoved, api.onChanged, api.onMoved, api.onChildrenReordered, api.onImportEnded];
    events.forEach((event) => event.addListener(onChange));
    return () => events.forEach((event) => event.removeListener(onChange));
  }, [load]);

  const move = (from: number, to: number) => {
    const api = bookmarksApi();
    if (!api || !bar) return;
    const target = barMove(bar.children, from, to);
    if (!target) return;
    // Show it at once, as Chrome will order it (index counted before the move).
    const at = bar.children.findIndex((node) => node.id === target.id);
    const children = [...bar.children];
    const [node] = children.splice(at, 1);
    children.splice(target.index > at ? target.index - 1 : target.index, 0, node!);
    setBar({ ...bar, children });
    api.move(target.id, { parentId: bar.parentId, index: target.index }).catch(() => void load());
  };

  const migrate = async (apps: readonly { name: string; url: string }[]) => {
    const api = bookmarksApi();
    if (!api) return false;
    try {
      const parentId = await barFolder(api);
      if (!parentId) return false;
      for (const app of appsToMigrate(apps, await api.getChildren(parentId))) {
        await api.create({ parentId, title: app.name, url: app.url });
      }
      return true;
    } catch {
      return false;
    }
  };

  return { favorites: bar ? favoritesOf(bar.children) : [], move, migrate };
}
