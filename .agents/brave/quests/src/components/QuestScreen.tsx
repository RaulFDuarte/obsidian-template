import type { ReactNode } from 'react';
import type { Quest } from '../types.ts';
import './QuestScreen.css';

interface QuestScreenProps {
  quest: Quest;
  /** 1-based position of this quest in the current block's queue — drives
   * the pip row, the signature element of this screen. */
  position: number;
  total: number;
  /** The quest's `motivation` note, but only when `rulesEngine.neglectMotivation`
   * decided it's actually worth surfacing right now (quest gone unusually
   * long without being done) — undefined otherwise. This screen just
   * renders whatever it's given; it doesn't decide when that is. */
  motivationHint?: string;
  /** Elapsed-time readout for a focus session (backlog item opened from the
   * new tab). Absent for routine quests, which have no timer. */
  timer?: string;
  /** Small, non-blocking status line (e.g. "brain.fm: play not found"). */
  notice?: string;
  /** Button labels, for flows where done/snooze/skip mean something more
   * specific (a focus session ends rather than "completes"). */
  labels?: { complete: string; snooze: string; skip: string };
  /** Optional single-key hints shown on the buttons (focus mode: E, A, G). */
  shortcuts?: { complete?: string; snooze?: string; skip?: string };
  /** Keyboard-selected button index (0 = complete, 1 = snooze, 2 = skip), or -1. */
  selected?: number;
  onSelect?: (index: number) => void;
  /** Label above the title; by default the quest's type. */
  kicker?: string;
  /** Extra content below the buttons (focus mode: note field and key legend). */
  children?: ReactNode;
  onComplete: () => void;
  onSkip: () => void;
  onSnooze: () => void;
}

/**
 * Full-screen presentation of a single quest — what opens when the block's
 * notification is tapped. Deliberately "dumb": no session, scheduling, or
 * persistence logic lives here (that's questSession.ts) — it only renders
 * the current quest and reports the user's decision upward. Keeping it this
 * simple is what makes it trivially reusable if the shell around it changes
 * later (the Brave new tab today, a watch eventually).
 *
 * By explicit product decision, no effort/energy indicator is rendered
 * here (see types.ts): that kind of label was found to cause anticipatory
 * paralysis. `motivationHint` is
 * a different thing — a *why*, not a *how much it costs* — and only shows
 * up occasionally (see neglectMotivation), not on every quest.
 */
const DEFAULT_LABELS = { complete: 'Concluída', snooze: 'Snooze', skip: 'Pular' };

export function QuestScreen({
  quest,
  position,
  total,
  motivationHint,
  timer,
  notice,
  labels = DEFAULT_LABELS,
  shortcuts,
  selected = -1,
  onSelect,
  kicker,
  children,
  onComplete,
  onSkip,
  onSnooze,
}: QuestScreenProps) {
  const typeLabel = kicker ?? (quest.type === 'main' ? 'TAREFA PRINCIPAL' : 'TAREFA SECUNDÁRIA');

  return (
    <div className={`quest-screen quest-screen--${quest.type}`}>
      {/* A single pip says nothing about progress (focus mode is one item). */}
      {total > 1 && (
        <div className="quest-screen__pips" aria-hidden="true">
          {Array.from({ length: total }, (_, index) => (
            <span
              key={index}
              className={[
                'quest-screen__pip',
                index < position - 1 && 'quest-screen__pip--done',
                index === position - 1 && 'quest-screen__pip--current',
              ]
                .filter(Boolean)
                .join(' ')}
            />
          ))}
        </div>
      )}

      <span className="quest-screen__type">{typeLabel}</span>
      <h1 className="quest-screen__title">{quest.title}</h1>
      {timer !== undefined && (
        <span className="quest-screen__timer" role="timer">
          {timer}
        </span>
      )}
      {motivationHint && <p className="quest-screen__motivation">{motivationHint}</p>}

      <div className="quest-screen__actions">
        <button
          type="button"
          className={`quest-screen__button quest-screen__button--primary${selected === 0 ? ' quest-screen__button--selected' : ''}`}
          onClick={onComplete}
          onMouseEnter={() => onSelect?.(0)}
          onFocus={() => onSelect?.(0)}
        >
          <span>{labels.complete}</span>
          {shortcuts?.complete && <kbd className="quest-screen__kbd">{shortcuts.complete}</kbd>}
        </button>
        <button
          type="button"
          className={`quest-screen__button${selected === 1 ? ' quest-screen__button--selected' : ''}`}
          onClick={onSnooze}
          onMouseEnter={() => onSelect?.(1)}
          onFocus={() => onSelect?.(1)}
        >
          <span>{labels.snooze}</span>
          {shortcuts?.snooze && <kbd className="quest-screen__kbd">{shortcuts.snooze}</kbd>}
        </button>
        <button
          type="button"
          className={`quest-screen__button quest-screen__button--ghost${selected === 2 ? ' quest-screen__button--selected' : ''}`}
          onClick={onSkip}
          onMouseEnter={() => onSelect?.(2)}
          onFocus={() => onSelect?.(2)}
        >
          <span>{labels.skip}</span>
          {shortcuts?.skip && <kbd className="quest-screen__kbd">{shortcuts.skip}</kbd>}
        </button>
      </div>

      {children}

      {notice && <p className="quest-screen__notice">{notice}</p>}
    </div>
  );
}
