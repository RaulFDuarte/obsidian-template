import { useEffect, useState } from 'react';
import { addNote, endFocus, fetchFocus, goToGroup, type Focus } from '../flowBrave.ts';
import { NoteInput } from './NoteInput.tsx';
import { useElapsed } from './FocusScreen.tsx';
import './FocusPopup.css';

interface FocusPopupProps {
  title: string;
  startedAt: string;
  onEnd: () => void;
  onGoToGroup: () => void;
  onAddNote: (text: string) => Promise<boolean>;
}

/**
 * The toolbar popup during a focus session — the always-reachable side of
 * focus mode (the badge shows the minutes; this is what clicking it, or its
 * shortcut, opens). The note field has the keyboard from the start: type,
 * Enter saves. Alt+E / Alt+G work from anywhere; Esc closes the popup.
 */
export function FocusPopup({ title, startedAt, onEnd, onGoToGroup, onAddNote }: FocusPopupProps) {
  const elapsed = useElapsed(startedAt);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!event.altKey) return;
      const action = { e: onEnd, g: onGoToGroup }[event.key.toLowerCase()];
      if (action === undefined) return;
      event.preventDefault();
      action();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onEnd, onGoToGroup]);

  return (
    <div className="focus-popup">
      <span className="focus-popup__label">EM FOCO</span>
      <h1 className="focus-popup__title">{title}</h1>
      <span className="focus-popup__timer" role="timer">
        {elapsed}
      </span>
      <NoteInput onSave={onAddNote} autoFocus />
      <div className="focus-popup__actions">
        <button type="button" className="focus-popup__button focus-popup__button--primary" onClick={onEnd}>
          Encerrar foco
        </button>
        <button type="button" className="focus-popup__button" onClick={onGoToGroup}>
          Ir para o grupo
        </button>
      </div>
      <p className="focus-popup__keys keys" aria-hidden="true">
        <span>
          <kbd>Enter</kbd> nota
        </span>
        <span>
          <kbd>Alt</kbd>
          <kbd>E</kbd> encerrar
        </span>
        <span>
          <kbd>Alt</kbd>
          <kbd>G</kbd> grupo
        </span>
      </p>
    </div>
  );
}

/** Popup outside a focus session: nothing to act on, just say so. */
export function IdlePopup({ offline }: { offline: boolean }) {
  return (
    <div className="focus-popup focus-popup--idle">
      <span className="focus-popup__label">SEM FOCO</span>
      <p className="focus-popup__idle-text">
        {offline ? 'Serviço flow-brave fora do ar.' : 'Abra uma nova aba e escolha um grupo com Enter.'}
      </p>
    </div>
  );
}

/** Popup entry point (quests/index.html?popup): reads the focus from the
 * service and closes itself after an action that leaves it pointless. */
export function PopupRoot() {
  const [focus, setFocus] = useState<Focus | undefined | null | 'loading'>('loading');

  useEffect(() => {
    const load = () => void fetchFocus().then(setFocus);
    load();
    const timer = window.setInterval(load, 3000);
    return () => window.clearInterval(timer);
  }, []);

  if (focus === 'loading') return null;
  if (focus === undefined || focus === null) return <IdlePopup offline={focus === null} />;
  return (
    <FocusPopup
      title={focus.title}
      startedAt={focus.startedAt}
      onEnd={() => void endFocus().then(() => window.close())}
      onGoToGroup={() => void goToGroup(focus.id).then(() => window.close())}
      onAddNote={async (text) => (await addNote(focus.id, text)).ok}
    />
  );
}
