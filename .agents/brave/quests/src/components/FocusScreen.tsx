import { useEffect, useState, type RefObject } from 'react';
import { QuestScreen } from './QuestScreen.tsx';
import { NoteInput } from './NoteInput.tsx';
import { formatElapsed } from '../backlog.ts';
import type { Quest } from '../types.ts';
import './FocusScreen.css';

interface FocusScreenProps {
  quest: Quest;
  startedAt: string;
  motivationHint?: string;
  notice?: string;
  /** Keyboard-selected control (0 = end, 1 = postpone, 2 = group, 3 = note), or -1 when inactive. */
  selected?: number;
  onSelect?: (index: number) => void;
  onEnd: () => void;
  onPostpone: () => void;
  onGoToGroup: () => void;
  onAddNote: (text: string) => Promise<boolean>;
  /** The note field, so the page's N key can reach it. */
  noteRef: RefObject<HTMLInputElement | null>;
}

/** Ticking "m:ss" since `startedAt`. */
export function useElapsed(startedAt: string): string {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return formatElapsed(now - new Date(startedAt).getTime());
}

/**
 * QuestScreen in focus mode, the center of the page's D mode: one mission, a
 * running timer, a note field. The keys (Esc end, A postpone, G go to the
 * group, N write a note) come from the page (App.tsx's center model); in
 * the note field Enter saves, and Esc clears a draft and then leaves it
 * (the next Esc ends the focus, as everywhere else).
 */
export function FocusScreen({
  quest,
  startedAt,
  motivationHint,
  notice,
  selected = -1,
  onSelect,
  onEnd,
  onPostpone,
  onGoToGroup,
  onAddNote,
  noteRef,
}: FocusScreenProps) {
  const timer = useElapsed(startedAt);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.target === noteRef.current && event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        noteRef.current?.blur();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [noteRef]);

  return (
    <QuestScreen
      quest={quest}
      kicker="TAREFA EM FOCO"
      position={1}
      total={1}
      timer={timer}
      labels={{ complete: 'Encerrar', snooze: 'Adiar', skip: 'Ir ao grupo' }}
      shortcuts={{ complete: 'Esc', snooze: 'A', skip: 'G' }}
      selected={selected}
      {...(onSelect ? { onSelect } : {})}
      onComplete={onEnd}
      onSnooze={onPostpone}
      onSkip={onGoToGroup}
      {...(motivationHint ? { motivationHint } : {})}
      {...(notice ? { notice } : {})}
    >
      <div
        className={`focus-screen__note${selected === 3 ? ' focus-screen__note--selected' : ''}`}
        onMouseEnter={() => onSelect?.(3)}
        onFocusCapture={() => onSelect?.(3)}
      >
        <NoteInput ref={noteRef} onSave={onAddNote} clearOnEscape />
        <kbd className="focus-screen__note-kbd" aria-hidden="true">
          I
        </kbd>
      </div>
    </QuestScreen>
  );
}
