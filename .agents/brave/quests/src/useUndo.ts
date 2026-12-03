/**
 * Ctrl+Z for the last destructive or structural action, in plain terms: the
 * screen does something, calls `push(label, undo)`, and for about 6 seconds a
 * snackbar says "<label> · Ctrl+Z desfaz". Ctrl+Z (outside typing fields, which
 * keep their own undo) or the snackbar's button runs `undo`; after that, or when
 * the time is up, the chance is gone. There is no history: a new `push` replaces
 * the pending one. Any screen can use it; `<Snackbar>` draws it.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { ownedByTarget } from './sections.ts';

export const UNDO_MS = 6000;

export interface PendingUndo {
  /** What happened, as the snackbar says it ("Arquivado"). */
  label: string;
  undo: () => void | Promise<void>;
  /** Changes with every push (restarts the countdown bar). */
  id: number;
}

type KeyLike = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>;

/** Ctrl+Z (or Cmd+Z), without Shift (that is redo) or Alt. */
export const isUndoKey = (event: KeyLike) => (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'z';

/** The snackbar's sentence. */
export const undoMessage = (label: string) => `${label} · Ctrl+Z desfaz`;

export function useUndo(ms = UNDO_MS) {
  const [pending, setPending] = useState<PendingUndo | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const counter = useRef(0);

  const clear = useCallback(() => {
    clearTimeout(timer.current);
    setPending(null);
  }, []);

  const push = useCallback(
    (label: string, undo: () => void | Promise<void>) => {
      clearTimeout(timer.current);
      counter.current += 1;
      setPending({ label, undo, id: counter.current });
      timer.current = setTimeout(() => setPending(null), ms);
    },
    [ms]
  );

  const run = useCallback(() => {
    if (!pending) return;
    clear();
    void pending.undo();
  }, [pending, clear]);

  useEffect(() => {
    if (!pending) return;
    const onKey = (event: KeyboardEvent) => {
      if (!isUndoKey(event) || ownedByTarget(event)) return;
      event.preventDefault();
      run();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pending, run]);

  useEffect(() => () => clearTimeout(timer.current), []);

  return { pending, push, run, clear, ms } as const;
}
