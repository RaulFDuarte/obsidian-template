import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import type { SectionId } from '../flowBrave.ts';
import type { CalendarView } from '../calendar.ts';
import { minimalScroll } from '../calendar.ts';
import { commandFor, globalFor, GLOBAL_LEGEND, ownedByTarget, type CenterModel, type GlobalAction, type HomeCommand, type Legend, type SectionModel, type TopModel } from '../sections.ts';
import './Home.css';

/** A section this narrow (in columns) shows a summary of itself in the
 * mosaic and expands over its neighbours when it gets the focus. */
const NARROW = 2;
/** Room left beside a section scrolled into view, in px: the mosaic's side padding (2.5rem), so the
 * first and last sections land exactly where they sit when the row isn't scrolled. */
const SCROLL_MARGIN = 40;
/** Breathing room above/below a vertically scrolled focused item, in px. */
const VERTICAL_SCROLL_MARGIN = 16;
/** Any focused item across Tarefas, Do dia, Hoje (day/week/month/ghost) and YouTube. */
const SELECTED_SELECTOR = [
  '.backlog__card--selected',
  '.backlog__deleted--selected',
  '.daily__read--selected',
  '.today__row--selected',
  '.cal-item--selected',
  '.cal-item--ghost',
  '.week-grid__slot--selected',
  '.week-grid__slot--ghost',
  '.month__day--cursor',
  '.watch-later__video--selected',
].join(', ');
const TITLE_SELECTOR = '.calendar__header, .section-label';

/** Scrolls `scroller` vertically only as much as needed so `target` stays in view (or down-only on mouse hover). */
function scrollIntoContainer(scroller: HTMLElement, target: HTMLElement, bothWays: boolean) {
  const view = scroller.getBoundingClientRect();
  const rect = target.getBoundingClientRect();
  const delta = minimalScroll(view.top, view.bottom, rect.top, rect.bottom, VERTICAL_SCROLL_MARGIN);
  if (delta > 0 || (bothWays && delta < 0)) scroller.scrollTop += delta;
}

interface HomeProps {
  /** Active sections, in the config's order, with their width in columns (a column is 1/12 of the page). */
  sections: { model: SectionModel; width: number }[];
  /** D mode ("one thing now"): the mission in focus or the routine block on now. */
  center?: CenterModel | undefined;
  /** The top bar (weather and favorites), above both modes. */
  top: TopModel;
  /** The config overlay is open: it owns the keyboard. */
  paused: boolean;
  onOpenConfig: () => void;
  notice?: string | undefined;
  /** Q (and Enter on the TAREFAS heading): the mission creator. */
  onCreateMission: () => void;
  /** P: Projetos. */
  onOpenProjects: () => void;
  /** O: Notas e recursos. */
  onOpenNotes: () => void;
  /** /: the palette. */
  onOpenPalette: () => void;
  /** D, W (or S), M: Hoje in that view. The layout moves the keyboard to Hoje. */
  onCalendar: (view: CalendarView) => void;
}

type Area = SectionId | 'center' | 'top';

/**
 * The new tab's layout, in one of two modes, and the map of the global keys.
 *
 * E (mosaic, the default): a row of sections, each as many columns wide as
 * the config says (a column is 1/12 of the page). The widths may add up to
 * more than 12: the row then scrolls sideways, and only as much as it takes
 * for the active section to be wholly in view. ←/→ move between sections,
 * ↑/↓ inside one. A narrow section (Do dia) expands over its neighbours, with
 * the rest blurred, while it has the focus (keyboard or mouse).
 *
 * D (one thing now): when a mission is in focus or a routine block is on,
 * that goes in the center and each section shrinks to a summary below it.
 * Focusing a summary (↓ then ←/→, or the mouse) expands it upward into the
 * whole column, the rest blurred; no Enter needed. Esc or ↑ at its top
 * collapses it back to the center.
 *
 * Headings: a section with a `title` (HOJE, TAREFAS) has its heading as a
 * stop of the keyboard: ↑ at its first item lands on it, ↓ goes back.
 *
 * The top bar is an area too: ↑ at the start of a section (or of the
 * center) goes up to it, ↓ or Esc comes back to where it was.
 *
 * Global keys (outside fields, overlays and a section's modal sub-mode): Q
 * creates a mission, D/W/S/M show Hoje's day, week or month, P opens
 * Projetos, O Notas e recursos, / the palette.
 *
 * Every key is in the legend at the bottom. What a key does inside a
 * section is the section's business (SectionModel.command).
 */
export function Home(props: HomeProps) {
  const { sections, center, top, paused, onOpenConfig, notice } = props;
  const ids = sections.map((section) => section.model.id);
  const [area, setArea] = useState<Area>(center ? 'center' : (ids[0] ?? 'center'));
  /** Where ↓/Esc on the top bar go back to. */
  const [belowTop, setBelowTop] = useState<Area>('center');
  /** E only: the narrow section with the focus was collapsed (Esc, mouse out). */
  const [collapsed, setCollapsed] = useState(false);
  /** The keyboard is on the active section's heading. */
  const [titled, setTitled] = useState(false);
  // The mouse counts only once it moves: a cursor resting where a section
  // appears must not grab the focus (and expand it) when the page opens.
  const [mouseMoved, setMouseMoved] = useState(false);
  useEffect(() => {
    const onMove = () => {
      lastInput.current = 'mouse';
      setMouseMoved(true);
    };
    window.addEventListener('mousemove', onMove);
    return () => window.removeEventListener('mousemove', onMove);
  }, []);
  const hover = (target: Area) => () => mouseMoved && target !== current && goTo(target);

  // The mode can change under the page (a focus starts or ends, a block's window opens):
  // keep the area valid for the mode on screen.
  const mode = center ? 'D' : 'E';
  // Entering D (a focus starts, a block's window opens, or the routine just loaded) starts at the center.
  const [shownMode, setShownMode] = useState(mode);
  if (shownMode !== mode) {
    setShownMode(mode);
    setArea(mode === 'D' ? 'center' : (ids[0] ?? 'center'));
    setCollapsed(false);
    setTitled(false);
  }
  const fallback: Area = center ? 'center' : (ids[0] ?? 'center');
  // A section in a sub-mode that grabs the keyboard (the ghost in Hoje) has it, wherever the user was.
  const grabbing = sections.find((candidate) => candidate.model.grab)?.model.id;
  const current: Area =
    grabbing ??
    (area === 'top' ? (top.count > 0 ? 'top' : fallback) : area === 'center' ? fallback : ids.includes(area) ? area : fallback);
  const section = sections.find((candidate) => candidate.model.id === current);
  const onTitle = titled && !grabbing && section?.model.title !== undefined;
  const expanded =
    mode === 'D' ? (current === 'center' || current === 'top' ? undefined : current) : section && section.width <= NARROW && !collapsed ? current : undefined;

  /** Set by the keyboard: the next layout scrolls the active section into view. */
  const scrollWanted = useRef(false);
  /** Tracks whether the last interaction was keyboard or mouse (mouse only scrolls down when cut off at the bottom). */
  const lastInput = useRef<'keyboard' | 'mouse'>('keyboard');
  const homeRef = useRef<HTMLDivElement>(null);

  const goTo = (target: Area) => {
    setArea(target);
    setCollapsed(false);
    setTitled(false);
  };

  const goUp = () => {
    if (top.count === 0) return;
    setBelowTop(current);
    top.select(top.entry);
    goTo('top');
  };

  // The focus leaves with the pointer or the window: an expanded section goes back to its column
  // (the keyboard-focused one too, whose panel the mouse never entered, so no mouseleave would fire).
  useEffect(() => {
    const leave = () => {
      if (!expanded || grabbing) return;
      if (mode === 'D') goTo('center');
      else setCollapsed(true);
    };
    const onOut = (event: globalThis.MouseEvent) => {
      if (event.relatedTarget === null && mouseMoved) leave();
    };
    document.addEventListener('mouseout', onOut);
    window.addEventListener('blur', leave);
    return () => {
      document.removeEventListener('mouseout', onOut);
      window.removeEventListener('blur', leave);
    };
  });

  // Each section is told whether it has the focus (a collapsed or unfocused one doesn't).
  const focusedId = collapsed ? undefined : current;
  useEffect(() => {
    for (const { model } of sections) model.setFocus?.(model.id === focusedId);
  });

  /** ←/→ past a section's edge: the next one. */
  const step = (cmd: HomeCommand) => {
    const at = ids.indexOf(current as SectionId);
    const next = ids[Math.min(ids.length - 1, Math.max(0, at + (cmd === 'left' || cmd === 'move-left' ? -1 : 1)))];
    if (next) goTo(next);
  };

  const command = (cmd: HomeCommand) => {
    scrollWanted.current = true;
    if (cmd === 'up' || cmd === 'down' || cmd === 'left' || cmd === 'right') {
      const focused = document.activeElement;
      if (focused instanceof HTMLElement && focused.closest('button, a')) focused.blur();
    }
    if (current === 'top') {
      if (top.command(cmd)) return;
      if (cmd === 'up') return top.address.focus();
      if (cmd === 'down' || cmd === 'back') goTo(belowTop);
      return;
    }
    if (current === 'center') {
      if (!center) return;
      if (center.command(cmd)) return;
      if (cmd === 'up') return center.selected > 0 ? center.select(center.selected - 1) : goUp();
      if (cmd === 'down') {
        if (center.selected < center.count - 1) return center.select(center.selected + 1);
        if (ids[0]) goTo(ids[0]);
      }
      return;
    }
    if (!section) return;
    const model = section.model;
    if (model.modal && model.command(cmd)) return;
    if (onTitle && model.title) {
      if (model.title.command(cmd)) return;
      if (cmd === 'down') {
        setTitled(false);
        return model.select(0);
      }
      if (cmd === 'up') return mode === 'D' ? goTo('center') : goUp();
      if (cmd === 'left' || cmd === 'right' || cmd === 'move-left' || cmd === 'move-right') return step(cmd);
      if (cmd === 'back') setTitled(false);
      return;
    }
    if (cmd === 'left' || cmd === 'right' || cmd === 'move-left' || cmd === 'move-right') {
      if (model.command(cmd)) return;
      return step(cmd);
    }
    if (cmd === 'up' && model.selected <= 0) {
      if (model.title) setTitled(true);
      else if (mode === 'D') goTo('center');
      else goUp();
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

  // A screen over the page takes the keyboard from the address bar.
  useEffect(() => {
    if (paused) top.address.blur();
  }, [paused]); // eslint-disable-line react-hooks/exhaustive-deps

  const global = (action: GlobalAction) => {
    if (action === 'create') return props.onCreateMission();
    if (action === 'projects') return props.onOpenProjects();
    if (action === 'notes') return props.onOpenNotes();
    if (action === 'palette') return props.onOpenPalette();
    props.onCalendar(action === 'day' ? 'dia' : action === 'week' ? 'semana' : 'mes');
    if (ids.includes('hoje')) {
      scrollWanted.current = true;
      goTo('hoje');
    }
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // Ctrl+L, F6 and Alt+D (the browser's own keys for the address bar) take the keyboard back to it.
      if (!paused && !event.metaKey && !event.shiftKey && ((event.ctrlKey && !event.altKey && event.key.toLowerCase() === 'l') || (event.altKey && !event.ctrlKey && event.key.toLowerCase() === 'd') || (event.key === 'F6' && !event.ctrlKey && !event.altKey))) {
        event.preventDefault();
        return top.address.focus();
      }
      if (paused || event.altKey || event.metaKey || ownedByTarget(event)) return;
      // Ctrl is only the period keys (Ctrl+←/→): the rest stays the browser's.
      if (event.ctrlKey && !event.key.startsWith('Arrow')) return;
      const modal = current !== 'top' && current !== 'center' && section?.model.modal === true;
      if (event.key === ',' && !modal && !event.ctrlKey) {
        event.preventDefault();
        return onOpenConfig();
      }
      if (!modal && !event.ctrlKey && top.shortcut(event)) return event.preventDefault();
      const action = modal ? undefined : globalFor(event);
      if (action) {
        lastInput.current = 'keyboard';
        event.preventDefault();
        return global(action);
      }
      const cmd = commandFor(event);
      if (cmd === undefined) return;
      lastInput.current = 'keyboard';
      event.preventDefault();
      command(cmd);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // --- the mosaic's minimal sideways scroll ---------------------------------------------

  const mosaicRef = useRef<HTMLElement>(null);
  /** The expanded panel grows toward the side with more room in view. */
  const [side, setSide] = useState<'left' | 'right'>('left');
  const widths = sections.map((candidate) => candidate.width).join();
  // A new view of Hoje (W, M) changes its width: bring the active section into view again.
  const shownWidths = useRef(widths);
  useLayoutEffect(() => {
    if (shownWidths.current !== widths) {
      shownWidths.current = widths;
      scrollWanted.current = true;
    }
    const mosaic = mosaicRef.current;
    if (!mosaic || mode !== 'E') return;
    const view = mosaic.getBoundingClientRect();
    const cell = mosaic.querySelector<HTMLElement>(`[data-section="${current}"]`);
    if (!cell) return;
    const box = cell.getBoundingClientRect();
    if (expanded === current) {
      const towards = box.left + box.width / 2 > view.left + view.width / 2 ? 'right' : 'left';
      if (towards !== side) return setSide(towards); // measured again once the panel is on its side
    }
    if (!scrollWanted.current) return;
    scrollWanted.current = false;
    const panel = expanded === current ? cell.querySelector<HTMLElement>('.mosaic__expanded')?.getBoundingClientRect() : undefined;
    const left = Math.min(box.left, panel?.left ?? box.left);
    const right = Math.max(box.right, panel?.right ?? box.right);
    const delta = minimalScroll(view.left, view.right, left, right, SCROLL_MARGIN);
    // Instant: a smooth scroll is a compositor animation, and stalls where those stall (a tab
    // that isn't painting), leaving the active section half out of view.
    if (delta !== 0) mosaic.scrollLeft += delta;
  });

  // --- keep the focused item vertically in view (keyboard both ways, mouse down-only) ---

  const lastFocused = useRef<HTMLElement | null>(null);
  const focusObserver = useRef<ResizeObserver | null>(null);
  useLayoutEffect(() => {
    const root = homeRef.current;
    if (!root || current === 'top' || current === 'center') {
      lastFocused.current = null;
      focusObserver.current?.disconnect();
      return;
    }
    const selector = onTitle ? TITLE_SELECTOR : SELECTED_SELECTOR;
    let scroller: HTMLElement | null = null;
    let scope: HTMLElement | null = null;
    let mosaicForPanel: HTMLElement | null = null;
    let panelInMosaic: HTMLElement | null = null;
    if (mode === 'E') {
      const mosaic = mosaicRef.current;
      const cell = mosaic?.querySelector<HTMLElement>(`[data-section="${current}"]`) ?? null;
      const panel = expanded === current ? (cell?.querySelector<HTMLElement>('.mosaic__expanded') ?? null) : null;
      mosaicForPanel = mosaic;
      panelInMosaic = panel;
      scroller = panel ?? mosaic;
      scope = panel ?? cell;
    } else if (expanded === current) {
      scroller = root.querySelector<HTMLElement>(`.one-thing__slot[data-section="${current}"] .one-thing__expanded`);
      scope = scroller;
    }
    const target = scope?.querySelector<HTMLElement>(selector) ?? null;
    if (!scroller || !target) {
      lastFocused.current = null;
      focusObserver.current?.disconnect();
      return;
    }
    if (target !== lastFocused.current) {
      lastFocused.current = target;
      const bothWays = lastInput.current === 'keyboard';
      if (mosaicForPanel && panelInMosaic) scrollIntoContainer(mosaicForPanel, panelInMosaic, true);
      scrollIntoContainer(scroller, target, bothWays);
      focusObserver.current?.disconnect();
      if (typeof ResizeObserver !== 'undefined') {
        const container = scroller;
        const observed = target;
        const observer = new ResizeObserver(() => {
          scrollIntoContainer(container, observed, false);
        });
        observer.observe(observed);
        focusObserver.current = observer;
      }
    }
  });
  useEffect(() => () => focusObserver.current?.disconnect(), []);

  const typing = top.address.focused;
  const legend: Legend =
    typing
      ? top.address.legend
      : current === 'top'
      ? top.legend
      : current === 'center'
        ? [...(center?.legend ?? []), ...(ids.length ? ([[['↓'], 'seções']] as Legend) : [])]
        : section?.model.modal
          ? section.model.legend
          : onTitle
            ? [...([[['←', '→'], 'seção']] as Legend), ...section!.model.title!.legend]
            : [...([[['←', '→'], 'seção']] as Legend), ...(section?.model.legend ?? []), ...(mode === 'D' ? ([[['Esc'], 'voltar']] as Legend) : [])];
  const modalNow = current !== 'top' && current !== 'center' && section?.model.modal === true;

  /** A click on a heading: it gets the keyboard, and does its main thing. */
  const clickTitle = (model: SectionModel) => (event: MouseEvent) => {
    if (!model.title || !(event.target as HTMLElement).closest('.section-label, .calendar__header')) return;
    if ((event.target as HTMLElement).closest('button')) return void goTo(model.id); // the view switch's own buttons
    setArea(model.id);
    setCollapsed(false);
    setTitled(true);
    model.title.click?.();
  };

  return (
    <>
      {top.render(current === 'top')}
      <div className={`home home--${mode}`} ref={homeRef}>
        {mode === 'E' ? (
          <main className="mosaic" ref={mosaicRef}>
            {sections.map(({ model, width }) => {
              const isExpanded = expanded === model.id;
              return (
                <div
                  key={model.id}
                  className={[
                    'mosaic__cell',
                    current === model.id && 'mosaic__cell--active',
                    current === model.id && onTitle && 'mosaic__cell--titled',
                    isExpanded && 'mosaic__cell--expanded',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  style={{ '--span': width } as CSSProperties}
                  data-section={model.id}
                  data-width={width}
                  onMouseEnter={hover(model.id)}
                  onClick={clickTitle(model)}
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
            })}
          </main>
        ) : (
          <main className="one-thing">
            <div className={`one-thing__center${current === 'center' ? ' one-thing__center--active' : ''}`} onMouseEnter={hover('center')}>
              {center?.render(current === 'center')}
            </div>
            <div className="one-thing__summaries" style={{ gridTemplateColumns: `repeat(${Math.max(1, sections.length)}, minmax(0, 1fr))` }}>
              {sections.map(({ model, width }) => (
                <div key={model.id} className="one-thing__slot" data-section={model.id} onMouseEnter={hover(model.id)}>
                  <button type="button" className={`summary${current === model.id ? ' summary--active' : ''}`} onClick={() => goTo(model.id)}>
                    <span className="section-label">{model.label}</span>
                    {model.summary}
                  </button>
                  {expanded === model.id && (
                    <div
                      className={`one-thing__expanded${width > 4 ? ' one-thing__expanded--wide' : ''}${onTitle ? ' one-thing__expanded--titled' : ''}`}
                      onMouseLeave={() => mouseMoved && !grabbing && goTo('center')}
                      onClick={clickTitle(model)}
                    >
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
            {[...legend, ...(modalNow || typing ? [] : GLOBAL_LEGEND)].map(([keys, label], index) => (
              <span key={`${index}-${label}`}>
                {keys.map((key) => (
                  <kbd key={key}>{key}</kbd>
                ))}{' '}
                {label}
              </span>
            ))}
          </p>
        </footer>
      </div>
    </>
  );
}
