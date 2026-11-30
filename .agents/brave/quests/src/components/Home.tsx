import { useEffect, useState, type CSSProperties } from 'react';
import type { SectionId } from '../flowBrave.ts';
import { commandFor, GLOBAL_LEGEND, ownedByTarget, type CenterModel, type HomeCommand, type Legend, type SectionModel } from '../sections.ts';
import './Home.css';

/** A section this narrow (of 12 columns) shows a summary of itself in the
 * mosaic and expands over its neighbours when it gets the focus. */
const NARROW = 2;

interface HomeProps {
  /** Active sections, in the config's order, with their width (of 12). */
  sections: { model: SectionModel; width: number }[];
  /** D mode ("one thing now"): the mission in focus or the routine block on now. */
  center?: CenterModel | undefined;
  apps: { name: string; url: string }[];
  /** The config overlay is open: it owns the keyboard. */
  paused: boolean;
  onOpenConfig: () => void;
  notice?: string | undefined;
}

type Area = SectionId | 'center';

/**
 * The new tab's layout, in one of two modes.
 *
 * E (mosaic, the default): a 12-column grid, each section as wide as the
 * config says. ←/→ move between sections, ↑/↓ inside one. A narrow section
 * (Do dia) expands over its neighbours, with the rest blurred, while it has
 * the focus (keyboard or mouse).
 *
 * D (one thing now): when a mission is in focus or a routine block is on,
 * that goes in the center and each section shrinks to a summary below it.
 * Focusing a summary (↓ then ←/→, or the mouse) expands it upward into the
 * whole column, the rest blurred; no Enter needed. Esc or ↑ at its top
 * collapses it back to the center.
 *
 * Every key is in the legend at the bottom. What a key does inside a
 * section is the section's business (SectionModel.command).
 */
export function Home({ sections, center, apps, paused, onOpenConfig, notice }: HomeProps) {
  const ids = sections.map((section) => section.model.id);
  const [area, setArea] = useState<Area>(center ? 'center' : (ids[0] ?? 'center'));
  /** E only: the narrow section with the focus was collapsed (Esc, mouse out). */
  const [collapsed, setCollapsed] = useState(false);
  // The mouse counts only once it moves: a cursor resting where a section
  // appears must not grab the focus (and expand it) when the page opens.
  const [mouseMoved, setMouseMoved] = useState(false);
  useEffect(() => {
    if (mouseMoved) return;
    const onMove = () => setMouseMoved(true);
    window.addEventListener('mousemove', onMove, { once: true });
    return () => window.removeEventListener('mousemove', onMove);
  }, [mouseMoved]);
  const hover = (target: Area) => () => mouseMoved && goTo(target);

  // The mode can change under the page (a focus starts or ends, a block's window opens):
  // keep the area valid for the mode on screen.
  const mode = center ? 'D' : 'E';
  // Entering D (a focus starts, a block's window opens, or the routine just loaded) starts at the center.
  const [shownMode, setShownMode] = useState(mode);
  if (shownMode !== mode) {
    setShownMode(mode);
    setArea(mode === 'D' ? 'center' : (ids[0] ?? 'center'));
    setCollapsed(false);
  }
  const current: Area = area === 'center' ? (center ? 'center' : (ids[0] ?? 'center')) : ids.includes(area) ? area : center ? 'center' : (ids[0] ?? 'center');
  const section = sections.find((candidate) => candidate.model.id === current);
  const expanded =
    mode === 'D' ? (current === 'center' ? undefined : current) : section && section.width <= NARROW && !collapsed ? current : undefined;

  const goTo = (target: Area) => {
    setArea(target);
    setCollapsed(false);
  };

  const command = (cmd: HomeCommand) => {
    if (current === 'center') {
      if (!center) return;
      if (center.command(cmd)) return;
      if (cmd === 'up' && center.selected > 0) return center.select(center.selected - 1);
      if (cmd === 'down') {
        if (center.selected < center.count - 1) return center.select(center.selected + 1);
        if (ids[0]) goTo(ids[0]);
      }
      return;
    }
    if (!section) return;
    const model = section.model;
    if (model.modal && model.command(cmd)) return;
    if (cmd === 'left' || cmd === 'right') {
      const at = ids.indexOf(current);
      const next = ids[Math.min(ids.length - 1, Math.max(0, at + (cmd === 'left' ? -1 : 1)))];
      if (next) goTo(next);
      return;
    }
    if (cmd === 'up' && model.selected <= 0) {
      if (mode === 'D') goTo('center');
      return;
    }
    if (model.command(cmd)) return;
    // U where the section has nothing to refresh: refresh the ones that do (a failed YouTube read is retried from anywhere).
    if (cmd === 'refresh') return void sections.forEach((other) => other.model.command('refresh'));
    if (cmd === 'up') return model.select(model.selected - 1);
    if (cmd === 'down') return model.select(Math.min(model.count - 1, model.selected + 1));
    if (cmd === 'back') {
      if (mode === 'D') goTo('center');
      else setCollapsed(true);
    }
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (paused || event.altKey || event.ctrlKey || event.metaKey || ownedByTarget(event)) return;
      if (event.key === ',') {
        event.preventDefault();
        return onOpenConfig();
      }
      if (/^[1-9]$/.test(event.key)) {
        const app = apps[Number(event.key) - 1];
        if (app) {
          event.preventDefault();
          window.location.assign(app.url);
        }
        return;
      }
      const cmd = commandFor(event);
      if (cmd === undefined) return;
      event.preventDefault();
      command(cmd);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const legend: Legend =
    current === 'center'
      ? [...(center?.legend ?? []), ...(ids.length ? ([[['↓'], 'seções']] as Legend) : [])]
      : section?.model.modal
        ? section.model.legend
        : [...([[['←', '→'], 'seção']] as Legend), ...(section?.model.legend ?? []), ...(mode === 'D' ? ([[['Esc'], 'voltar']] as Legend) : [])];

  return (
    <div className={`home home--${mode}`}>
      {mode === 'E' ? (
        <main className="mosaic">
          {(() => {
            let column = 0;
            return sections.map(({ model, width }) => {
              const start = column % 12;
              column += width;
              const isExpanded = expanded === model.id;
              // The expanded panel grows toward the middle of the page.
              const side = start + width / 2 > 6 ? 'right' : 'left';
              return (
                <div
                  key={model.id}
                  className={`mosaic__cell${current === model.id ? ' mosaic__cell--active' : ''}`}
                  style={{ gridColumn: `span ${width}` } as CSSProperties}
                  data-section={model.id}
                  onMouseEnter={hover(model.id)}
                >
                  {isExpanded ? (
                    <>
                      <div className="mosaic__placeholder" aria-hidden="true">
                        {model.render(false)}
                      </div>
                      <div className={`mosaic__expanded mosaic__expanded--${side}`} onMouseLeave={() => mouseMoved && setCollapsed(true)}>
                        {model.render(true)}
                      </div>
                    </>
                  ) : (
                    model.render(current === model.id)
                  )}
                </div>
              );
            });
          })()}
        </main>
      ) : (
        <main className="one-thing">
          <div className={`one-thing__center${current === 'center' ? ' one-thing__center--active' : ''}`} onMouseEnter={hover('center')}>
            {center?.render(current === 'center')}
          </div>
          <div className="one-thing__summaries" style={{ gridTemplateColumns: `repeat(${Math.max(1, sections.length)}, minmax(0, 1fr))` }}>
            {sections.map(({ model }) => (
              <div key={model.id} className="one-thing__slot" data-section={model.id} onMouseEnter={hover(model.id)}>
                <button type="button" className={`summary${current === model.id ? ' summary--active' : ''}`} onClick={() => goTo(model.id)}>
                  <span className="section-label">{model.label}</span>
                  {model.summary}
                </button>
                {expanded === model.id && (
                  <div className="one-thing__expanded" onMouseLeave={() => mouseMoved && goTo('center')}>
                    {model.render(true)}
                  </div>
                )}
              </div>
            ))}
          </div>
        </main>
      )}
      {expanded && <div className="home__veil" aria-hidden="true" onClick={() => (mode === 'D' ? goTo('center') : setCollapsed(true))} />}
      <footer className="home__footer">
        {notice && <p className="home__notice">{notice}</p>}
        <p className="home__keys keys" aria-hidden="true">
          {[...legend, ...GLOBAL_LEGEND].map(([keys, label]) => (
            <span key={label}>
              {keys.map((key) => (
                <kbd key={key}>{key}</kbd>
              ))}{' '}
              {label}
            </span>
          ))}
        </p>
      </footer>
    </div>
  );
}
