/**
 * The focus session: one mission being worked on (its tab group open, a
 * timer running, brain.fm playing). The service owns it, so every new tab
 * and the toolbar popup agree; this hook mirrors it and polls, since a
 * focus can end elsewhere (popup, another tab, the group closed by hand).
 */

import { useEffect, useState } from 'react';
import { localDate, nextPostpone } from './backlog.ts';
import { addNote, endFocus, fetchFocus, goToGroup, isInsideExtension, openItem, postponeItem, type Focus } from './flowBrave.ts';

export function useFocus(onNotice: (text: string) => void) {
  const [focus, setFocus] = useState<Focus | undefined | 'loading'>(isInsideExtension() ? 'loading' : undefined);
  const [notice, setNotice] = useState<string>();

  useEffect(() => {
    if (isInsideExtension()) void fetchFocus().then((current) => setFocus(current ?? undefined));
  }, []);

  const active = focus !== undefined && focus !== 'loading';
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => {
      void fetchFocus().then((current) => {
        if (current !== null) setFocus(current);
      });
    }, 5000);
    return () => window.clearInterval(timer);
  }, [active]);

  /** Opens a mission: its group (a task first becomes one) and the focus on it. */
  const start = (id: string, title: string) => {
    setFocus({ id, title, startedAt: new Date().toISOString() });
    setNotice(undefined);
    void openItem(id).then((result) => {
      if (result.ok) return setNotice(result.warnings.join(' ') || undefined);
      setFocus(undefined);
      onNotice(`Não consegui abrir "${title}": ${result.warnings.join(' ')}`);
    });
  };

  const actions = {
    end: () => {
      setFocus(undefined);
      void endFocus().then((result) => {
        if (result.warnings.length) onNotice(result.warnings.join(' '));
      });
    },
    /** Out of sight for a few days (the short ladder when it's high priority), and the focus ends. */
    postpone: (high: boolean) => {
      if (!active) return;
      const next = nextPostpone({ postponeCount: 0 }, localDate(new Date()), high);
      const id = focus.id;
      setFocus(undefined);
      void postponeItem(id, next.reviewOn, next.postponeCount).then(() => endFocus());
    },
    goToGroup: () => {
      if (!active) return;
      setNotice(undefined);
      void goToGroup(focus.id).then((result) => setNotice(result.warnings.join(' ') || undefined));
    },
    addNote: async (text: string) => (active ? (await addNote(focus.id, text)).ok : false),
  };

  return { focus, notice, start, actions } as const;
}
