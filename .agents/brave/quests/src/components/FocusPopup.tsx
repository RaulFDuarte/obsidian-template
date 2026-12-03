import { useEffect, useState } from 'react';
import { localDate, nextPostpone } from '../backlog.ts';
import { addNote, endFocus, fetchFocus, goToGroup, postponeAndEndFocus, type Focus } from '../flowBrave.ts';
import type { PostponeSuggestion } from '../useFocus.ts';
import { usePlanner } from '../usePlanner.tsx';
import { useProjects } from '../useProjects.ts';
import { useRoutine } from '../useRoutine.ts';
import { FocusPostpone } from './FocusPostpone.tsx';
import { NoteInput } from './NoteInput.tsx';
import { useElapsed } from './FocusScreen.tsx';
import './FocusPopup.css';

interface FocusPopupProps {
  title: string;
  startedAt: string;
  onEnd: () => void;
  onPostpone: () => void;
  onGoToGroup: () => void;
  onAddNote: (text: string) => Promise<boolean>;
}

/**
 * The toolbar popup during a focus session — the always-reachable side of
 * focus mode (the badge shows the minutes; this is what clicking it, or its
 * shortcut, opens). The note field has the keyboard from the start: type,
 * Enter saves. Esc ends the focus (a typed draft goes first: Esc clears it),
 * Alt+A postpones and Alt+G goes to the group (Alt+E ends too), all from
 * inside the field.
 */
export function FocusPopup({ title, startedAt, onEnd, onPostpone, onGoToGroup, onAddNote }: FocusPopupProps) {
  const elapsed = useElapsed(startedAt);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        return onEnd();
      }
      if (!event.altKey) return;
      const action = { e: onEnd, a: onPostpone, g: onGoToGroup }[event.key.toLowerCase()];
      if (action === undefined) return;
      event.preventDefault();
      action();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onEnd, onPostpone, onGoToGroup]);

  return (
    <div className="focus-popup">
      <span className="focus-popup__label">EM FOCO</span>
      <h1 className="focus-popup__title">{title}</h1>
      <span className="focus-popup__timer" role="timer">
        {elapsed}
      </span>
      <NoteInput onSave={onAddNote} autoFocus clearOnEscape />
      <div className="focus-popup__actions">
        <button type="button" className="focus-popup__button focus-popup__button--primary" onClick={onEnd}>
          Encerrar
        </button>
        <button type="button" className="focus-popup__button" onClick={onPostpone}>
          Adiar
        </button>
        <button type="button" className="focus-popup__button" onClick={onGoToGroup}>
          Ir ao grupo
        </button>
      </div>
      <p className="focus-popup__keys keys" aria-hidden="true">
        <span>
          <kbd>Enter</kbd> nota
        </span>
        <span>
          <kbd>Esc</kbd> encerrar
        </span>
        <span>
          <kbd>Alt</kbd>
          <kbd>A</kbd> adiar
        </span>
        <span>
          <kbd>Alt</kbd>
          <kbd>G</kbd> ir ao grupo
        </span>
      </p>
    </div>
  );
}

/** Popup when the service is down: nothing to act on, just say so. */
export function IdlePopup() {
  return (
    <div className="focus-popup focus-popup--idle">
      <span className="focus-popup__label">SEM SERVIÇO</span>
      <p className="focus-popup__idle-text">Serviço flow-brave fora do ar.</p>
    </div>
  );
}

/**
 * The popup without a focus: the task creator (the page's Q, same line and parser), with the keyboard from the
 * start. Enter creates and the popup closes; Esc closes it.
 */
export function CreatorPopup() {
  const today = useState(() => localDate(new Date()))[0];
  const [notice, setNotice] = useState<string>();
  const routine = useRoutine(true);
  const projects = useProjects(true);
  const planner = usePlanner({
    today,
    blocks: routine.blocks,
    projects: projects.projects === 'loading' ? undefined : projects.projects,
    reloadProjects: projects.reload,
    setVariant: routine.setVariant,
    postponeBlock: routine.postpone,
    onChanged: () => {},
    onNotice: setNotice,
  });

  const [opened, setOpened] = useState(false);
  useEffect(() => {
    planner.openCreator();
    setOpened(true);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // The creator closed itself (Esc, or Enter after it was written): nothing else is left in the popup.
  useEffect(() => {
    if (opened && !planner.open) window.close();
  }, [opened, planner.open]);

  return (
    <>
      {planner.element}
      {notice && <p className="focus-popup__notice">{notice}</p>}
    </>
  );
}

/** The popup in a focus: the focus screen, or the day picker of "Adiar" in its place. */
function ActiveFocusPopup({ focus }: { focus: Focus }) {
  const today = useState(() => localDate(new Date()))[0];
  const [postponing, setPostponing] = useState<PostponeSuggestion>();
  const end = () => void endFocus().then(() => window.close());

  if (postponing) {
    return (
      <FocusPostpone
        title={focus.title}
        today={today}
        suggested={postponing.reviewOn}
        onConfirm={(reviewOn) => void postponeAndEndFocus(focus.id, reviewOn, postponing.postponeCount).then(() => window.close())}
        onCancel={() => setPostponing(undefined)}
      />
    );
  }
  return (
    <FocusPopup
      title={focus.title}
      startedAt={focus.startedAt}
      onEnd={end}
      onPostpone={() => setPostponing(nextPostpone({ postponeCount: 0 }, today, false))}
      onGoToGroup={() => void goToGroup(focus.id).then(() => window.close())}
      onAddNote={async (text) => (await addNote(focus.id, text)).ok}
    />
  );
}

/** Popup entry point (quests/index.html?popup): a focus in progress, or the task creator. The focus is
 * read from the service; the popup closes itself after an action that leaves it pointless. */
export function PopupRoot() {
  const [focus, setFocus] = useState<Focus | undefined | null | 'loading'>('loading');

  useEffect(() => {
    void fetchFocus().then(setFocus);
    // Only a running focus is followed (it can end elsewhere); a creator being typed in must not change under the hands.
    const timer = window.setInterval(() => {
      void fetchFocus().then((current) => setFocus((previous) => (previous && previous !== 'loading' ? current : previous)));
    }, 3000);
    return () => window.clearInterval(timer);
  }, []);

  if (focus === 'loading') return null;
  if (focus === null) return <IdlePopup />;
  if (focus === undefined) return <CreatorPopup />;
  return <ActiveFocusPopup focus={focus} />;
}
