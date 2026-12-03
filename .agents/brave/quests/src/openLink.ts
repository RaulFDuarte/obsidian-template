/**
 * Links of the cards (videos, articles, comments) open in the page itself on
 * a click; with the middle button (scroll wheel) they open in a new tab in the
 * background, like any link, without taking the page from where it is.
 * The cards are buttons, not anchors, so the browser does none of this alone.
 */

import type { MouseEvent } from 'react';

interface TabsApi {
  create?: (options: { url: string; active: boolean }) => Promise<unknown>;
}

/** A new tab behind this one: through the extension's tabs API, or a plain new window as a fallback. */
export function openInBackground(url: string): void {
  const tabs = (globalThis as { chrome?: { tabs?: TabsApi } }).chrome?.tabs;
  if (tabs?.create) void tabs.create({ url, active: false });
  else window.open(url, '_blank', 'noopener');
}

/** The middle button's own handlers for a card's button: `mousedown` stops the browser's autoscroll, `auxclick` opens the link. */
export function middleClick(url: string | undefined) {
  return {
    onMouseDown: (event: MouseEvent) => {
      if (event.button === 1 && url) event.preventDefault();
    },
    onAuxClick: (event: MouseEvent) => {
      if (event.button !== 1 || !url) return;
      event.preventDefault();
      openInBackground(url);
    },
  };
}
