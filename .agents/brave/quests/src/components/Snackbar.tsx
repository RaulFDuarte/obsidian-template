/**
 * A short notice at the bottom with a way back: "<what happened> · Ctrl+Z desfaz"
 * and a "Desfazer" button for the mouse. Pair it with `useUndo`, which owns the
 * time and the key. It never takes the focus: the keyboard stays where it was.
 */

import { undoMessage, UNDO_MS, type PendingUndo } from '../useUndo.ts';
import './Snackbar.css';

interface SnackbarProps {
  pending: PendingUndo | null;
  /** Runs the undo (what Ctrl+Z does). */
  onUndo: () => void;
  /** Time left to undo, only for the countdown bar. */
  ms?: number;
}

export function Snackbar({ pending, onUndo, ms = UNDO_MS }: SnackbarProps) {
  if (!pending) return null;
  return (
    <div className="snackbar" role="status" aria-live="polite">
      <span className="snackbar__text">{undoMessage(pending.label)}</span>
      <button type="button" className="snackbar__button" tabIndex={-1} onMouseDown={(event) => event.preventDefault()} onClick={onUndo}>
        Desfazer
      </button>
      <span key={pending.id} className="snackbar__bar" style={{ animationDuration: `${ms}ms` }} />
    </div>
  );
}
