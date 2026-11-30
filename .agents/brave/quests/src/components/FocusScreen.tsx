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
 * running timer, a note field. The keys (E end, A postpone, G go to the
 * group, N write a note) come from the page (App.tsx's center model); in
 * the note field Enter saves and Esc leaves it.
 */
export function FocusScreen({ quest, startedAt, motivationHint, notice, onEnd, onPostpone, onGoToGroup, onAddNote, noteRef }: FocusScreenProps) {
  const timer = useElapsed(startedAt);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.target === noteRef.current && event.key === 'Escape') noteRef.current?.blur();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [noteRef]);

  return (
    <QuestScreen
      quest={quest}
      kicker="MISSÃO EM FOCO"
      position={1}
      total={1}
      timer={timer}
      labels={{ complete: 'Encerrar foco', snooze: 'Adiar', skip: 'Ir para o grupo' }}
      onComplete={onEnd}
      onSnooze={onPostpone}
      onSkip={onGoToGroup}
      {...(motivationHint ? { motivationHint } : {})}
      {...(notice ? { notice } : {})}
    >
      <div className="focus-screen__note">
        <NoteInput ref={noteRef} onSave={onAddNote} />
      </div>
    </QuestScreen>
  );
}
