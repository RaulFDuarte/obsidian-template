/**
 * The focus session: one mission being worked on (its tab group open, a
 * timer running, brain.fm playing). The service owns it, so every new tab
 * and the toolbar popup agree; this hook mirrors it and polls, since a
 * focus can end elsewhere (popup, another tab, the group closed by hand).
 */

import { useEffect, useState } from 'react';
import { localDate, nextPostpone } from './backlog.ts';
import {
  addNote, endFocus, fetchFocus, goToGroup, isInsideExtension, openItem, postponeAndEndFocus, type Focus, type FocusOrigin,
} from './flowBrave.ts';

/** The day the postpone picker opens on (the ladder's step) and the count that goes with it. */
export interface PostponeSuggestion {
  reviewOn: string;
  postponeCount: number;
}

export function useFocus(onNotice: (text: string) => void) {
  const [focus, setFocus] = useState<Focus | undefined | 'loading'>(isInsideExtension() ? 'loading' : undefined);
  const [notice, setNotice] = useState<string>();
  /** The day picker of "Adiar" is open (the focus goes on until a day is chosen). */
  const [postponing, setPostponing] = useState<PostponeSuggestion>();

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

  /** Opens a mission: its group (a task first becomes one) and the focus on it. `origin`: where to go back to when it ends. */
  const start = (id: string, title: string, origin?: FocusOrigin) => {
    setFocus({ id, title, startedAt: new Date().toISOString() });
    setNotice(undefined);
    void openItem(id, origin).then((result) => {
      if (result.ok) return setNotice(result.warnings.join(' ') || undefined);
      setFocus(undefined);
      onNotice(`Não consegui abrir "${title}": ${result.warnings.join(' ')}`);
    });
  };

  const actions = {
    end: () => {
      setFocus(undefined);
      setPostponing(undefined);
      void endFocus().then((result) => {
        if (result.warnings.length) onNotice(result.warnings.join(' '));
      });
    },
    /** "Adiar": asks for the day first (the ladder's step is the suggestion); nothing is written until it is chosen. */
    askPostpone: (high: boolean) => {
      if (active) setPostponing(nextPostpone({ postponeCount: 0 }, localDate(new Date()), high));
    },
    cancelPostpone: () => setPostponing(undefined),
    /** The day was chosen: out of sight until then, and the focus ends. */
    confirmPostpone: (reviewOn: string) => {
      if (!active || !postponing) return;
      const id = focus.id;
      const { postponeCount } = postponing;
      setPostponing(undefined);
      void postponeAndEndFocus(id, reviewOn, postponeCount).then((result) => {
        if (!result.ok) return onNotice(`Não consegui adiar: ${result.warnings.join(' ')}`);
        setFocus(undefined);
        if (result.warnings.length) onNotice(result.warnings.join(' '));
      });
    },
    goToGroup: () => {
      if (!active) return;
      setNotice(undefined);
      void goToGroup(focus.id).then((result) => setNotice(result.warnings.join(' ') || undefined));
    },
    addNote: async (text: string) => (active ? (await addNote(focus.id, text)).ok : false),
  };

  return { focus, notice, postponing, start, actions } as const;
}
