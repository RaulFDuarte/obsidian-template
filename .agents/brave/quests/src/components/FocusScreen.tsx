import { useEffect, useRef, useState } from 'react';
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
 * QuestScreen in focus mode: one backlog item, a running timer, a note
 * field, and keys for everything (E end, A postpone, G go to the group,
 * N write a note — Enter saves, Esc leaves the field).
 */
export function FocusScreen({ quest, startedAt, motivationHint, notice, onEnd, onPostpone, onGoToGroup, onAddNote }: FocusScreenProps) {
  const timer = useElapsed(startedAt);
  const noteRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.target === noteRef.current) {
        if (event.key === 'Escape') noteRef.current?.blur();
        return;
      }
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const action = { e: onEnd, a: onPostpone, g: onGoToGroup, n: () => noteRef.current?.focus() }[event.key.toLowerCase()];
      if (action === undefined) return;
      event.preventDefault();
      action();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onEnd, onPostpone, onGoToGroup]);

  return (
    <QuestScreen
      quest={quest}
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
      <p className="focus-screen__keys keys" aria-hidden="true">
        <span>
          <kbd>E</kbd> encerrar
        </span>
        <span>
          <kbd>A</kbd> adiar
        </span>
        <span>
          <kbd>G</kbd> ir para o grupo
        </span>
        <span>
          <kbd>N</kbd> nota
        </span>
      </p>
    </QuestScreen>
  );
}
