import type { Block, BlockVariant, Quest } from "../types.ts";
import { getActiveVariant } from "../blockVariant.ts";
import "./Dashboard.css";

interface DashboardProps {
  block: Block;
  questsById: ReadonlyMap<string, Quest>;
  onStart: () => void;
  onChangeVariant: () => void;
  /** Marks a quest as blocked on someone/something else — see types.ts on
   * QuestStatus. */
  onMarkWaiting: (questId: string) => void;
  /** Moves a 'waiting' quest back to 'pending', returning it to the active
   * list. */
  onUnblock: (questId: string) => void;
  /** Checks a quest off (or back on) right here, without starting the block. */
  onToggleDone?: (questId: string) => void;
  /** Index of the keyboard-selected quest in the active list, -1 for none. */
  selected?: number;
  /** One-line strip above the new tab's columns (label, quest chips, small
   * buttons) instead of the full-screen layout. */
  compact?: boolean;
}

const STATUS_LABEL: Record<Quest["status"], string> = {
  pending: "",
  done: "feita",
  skipped: "pulada",
  snoozed: "adiada",
  waiting: "aguardando",
};

/**
 * Home screen: today's block, its active variant, and where each quest
 * stands. Presentational only, same split as QuestScreen/VariantPicker —
 * it reads status off Quest.status but doesn't decide what a session does
 * with it (that's questSession.ts, invoked by App.tsx).
 *
 * 'waiting' quests are left out of the list entirely — same rule the rules
 * engine already applies (see rulesEngine.ts): a quest blocked on someone
 * else doesn't belong in the active view until it's manually unblocked.
 */
export function Dashboard(props: DashboardProps) {
  const {
    block,
    questsById,
    onStart,
    onChangeVariant,
    onMarkWaiting,
    onUnblock,
    onToggleDone,
    selected = -1,
    compact = false,
  } = props;
  const variant: BlockVariant = getActiveVariant(block);
  const allQuests = variant.questIds
    .map((id) => questsById.get(id))
    .filter((quest): quest is Quest => quest !== undefined);
  const quests = allQuests.filter((quest) => quest.status !== "waiting");
  const waitingQuests = allQuests.filter((quest) => quest.status === "waiting");

  const remaining = quests.filter(
    (quest) => quest.status === "pending" || quest.status === "snoozed",
  ).length;
  const startLabel =
    remaining === 0
      ? "Bloco concluído"
      : remaining === quests.length
        ? "Iniciar bloco"
        : "Continuar bloco";

  const questTitle = (quest: Quest) =>
    onToggleDone ? (
      <button
        type="button"
        className="dashboard__quest-title dashboard__quest-toggle"
        aria-pressed={quest.status === "done"}
        title={quest.status === "done" ? "Desmarcar (C)" : "Concluir (C)"}
        onClick={() => onToggleDone(quest.id)}
      >
        {quest.title}
      </button>
    ) : (
      <span className="dashboard__quest-title">{quest.title}</span>
    );

  if (compact) {
    // Same quest classes as the full layout (status, selected), as chips in a row.
    return (
      <div className="dashboard dashboard--strip">
        <div className="dashboard__strip-head">
          <span className="dashboard__label">{block.label.toUpperCase()}</span>
          <span className="dashboard__strip-variant">{variant.label}</span>
        </div>
        <ul className="dashboard__chips">
          {quests.map((quest, index) => (
            <li
              key={quest.id}
              className={`dashboard__quest dashboard__chip dashboard__quest--${quest.status}${index === selected ? " dashboard__quest--selected" : ""}`}
            >
              <span
                className={`dashboard__quest-dot dashboard__quest-dot--${quest.type}`}
                aria-hidden="true"
              />
              {questTitle(quest)}
            </li>
          ))}
        </ul>
        <div className="dashboard__strip-actions">
          <button
            type="button"
            className="dashboard__small dashboard__small--primary"
            onClick={onStart}
            disabled={remaining === 0}
          >
            {startLabel}
          </button>
          {block.variants.length > 1 && (
            <button
              type="button"
              className="dashboard__small"
              onClick={onChangeVariant}
            >
              Próxima variante
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="dashboard">
      <span className="dashboard__label">{block.label.toUpperCase()}</span>
      <h1 className="dashboard__title">{variant.label}</h1>

      <ul className="dashboard__quests">
        {quests.map((quest, index) => (
          <li
            key={quest.id}
            className={`dashboard__quest dashboard__quest--${quest.status}${index === selected ? " dashboard__quest--selected" : ""}`}
          >
            <span
              className={`dashboard__quest-dot dashboard__quest-dot--${quest.type}`}
              aria-hidden="true"
            />
            {questTitle(quest)}
            {STATUS_LABEL[quest.status] && (
              <span className="dashboard__quest-status">
                {STATUS_LABEL[quest.status]}
              </span>
            )}
            {(quest.status === "pending" || quest.status === "snoozed") && (
              <button
                type="button"
                className="dashboard__quest-action"
                onClick={() => onMarkWaiting(quest.id)}
              >
                Aguardando
              </button>
            )}
          </li>
        ))}
      </ul>

      {waitingQuests.length > 0 && (
        <div className="dashboard__waiting">
          <div className="dashboard__waiting-inner">
            <span className="dashboard__label dashboard__label--secondary">
              AGUARDANDO TERCEIROS
            </span>
            <ul className="dashboard__quests">
              {waitingQuests.map((quest) => (
                <li
                  key={quest.id}
                  className="dashboard__quest dashboard__quest--waiting"
                >
                  <span
                    className={`dashboard__quest-dot dashboard__quest-dot--${quest.type}`}
                    aria-hidden="true"
                  />
                  <span className="dashboard__quest-title">{quest.title}</span>
                  <button
                    type="button"
                    className="dashboard__quest-action"
                    onClick={() => onUnblock(quest.id)}
                  >
                    Desbloquear
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      <div className="dashboard__actions">
        <button
          type="button"
          className="dashboard__button dashboard__button--primary"
          onClick={onStart}
          disabled={remaining === 0}
        >
          {startLabel}
        </button>
        {block.variants.length > 1 && (
          <button
            type="button"
            className="dashboard__button dashboard__button--ghost"
            onClick={onChangeVariant}
          >
            Próxima variante
          </button>
        )}
      </div>
    </div>
  );
}
