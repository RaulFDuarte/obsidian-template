import type { SubItem } from '../flowBrave.ts';
import './CardDetails.css';

/** What a selected card shows when it grows (Hoje and Tarefas). */
export type CardDetails =
  | { kind: 'items'; items: SubItem[] }
  | { kind: 'tabs'; tabs: string[] }
  /** A routine block: its quests of the active variant, done or not. */
  | { kind: 'quests'; quests: { title: string; done: boolean }[] }
  | { kind: 'loading' };

/** How many lines a grown card shows before "+ N": it pushes the cards below, so it stays short. */
const MAX_LINES = 8;

function flatten(items: readonly SubItem[], depth = 0, out: { item: SubItem; depth: number }[] = []) {
  for (const item of items) {
    out.push({ item, depth });
    flatten(item.children, depth + 1, out);
  }
  return out;
}

/**
 * The lines under a selected card: the sub-items of Projetos (checkboxes and
 * bullets, indented), the first tabs of a group's note, or a block's quests.
 * Grows in height with a short animation and pushes the cards below; the
 * card's width never changes.
 */
export function CardDetailsView({ details }: { details: CardDetails }) {
  if (details.kind === 'loading') return <div className="card-details card-details--loading" aria-hidden="true" />;
  const lines =
    details.kind === 'items'
      ? flatten(details.items).map(({ item, depth }) => ({ text: item.text, mark: item.task ? (item.done ? '☑' : '☐') : '•', done: item.done, depth }))
      : details.kind === 'tabs'
        ? details.tabs.map((text) => ({ text, mark: '↗', done: false, depth: 0 }))
        : details.quests.map((quest) => ({ text: quest.title, mark: quest.done ? '☑' : '☐', done: quest.done, depth: 0 }));
  if (lines.length === 0) return null;
  const rest = lines.length - MAX_LINES;
  return (
    <div className="card-details">
      <ul className="card-details__list">
        {lines.slice(0, MAX_LINES).map((line, index) => (
          <li
            key={index}
            className={`card-details__line${line.done ? ' card-details__line--done' : ''}`}
            style={{ paddingLeft: `${line.depth * 0.9}rem` }}
          >
            <span className="card-details__mark" aria-hidden="true">
              {line.mark}
            </span>
            <span className="card-details__text">{line.text}</span>
          </li>
        ))}
        {rest > 0 && <li className="card-details__more">+ {rest}</li>}
      </ul>
    </div>
  );
}
