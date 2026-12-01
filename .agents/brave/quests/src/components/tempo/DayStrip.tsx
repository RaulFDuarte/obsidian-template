/**
 * The day strip with its two optional levels (order in the day, then the time on
 * the dial). All the behaviour is in dayStrip.ts; this file draws it and maps the
 * mouse to its inputs.
 *
 * API
 *   <DayStrip
 *     value={{ date: '2026-12-04', time: '09:00' }}   // where the item is now (time optional)
 *     today="2026-12-01"
 *     subject="Dentista"                             // the item's label, shown in the slot
 *     itemsFor={(date) => DayItem[]}                 // the day's list, without the item itself
 *     onCommit={(result: DayStripResult) => …}       // Enter, at any level
 *     onCancel={() => …}                             // Esc at level 0
 *   />
 * Optional props:
 * - `min?` (IsoDate, default `today`): first day allowed.
 * - `now?` ("HH:mm"): on today, the dial never suggests a time before it.
 * - `visibleDays?` (default 9). `active?` (default true): owns the keyboard while mounted.
 * - `onChange?(state)`, `onLegend?(legend)` for the page's key legend.
 *
 * Mouse: click a day to choose it (double click saves), the wheel or the ‹ › buttons walk
 * days or weeks, a click on the day's list moves the slot, a click on "hora" opens the dial,
 * and the dial takes drag and wheel as in Dial.tsx.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  dayStripLegend, followWindow, initDayStrip, reduceDayStrip, stripWindow,
  type DayItem, type DayStripContext, type DayStripInput, type DayStripResult, type DayStripState,
} from './dayStrip.ts';
import { dialTime, type DialBlock, type DialLegend } from './dial.ts';
import { MONTHS, MONTHS_SHORT, addDays, WEEKDAYS_SHORT, dayLabel, splitDate, weekday, type Hhmm, type IsoDate } from './datas.ts';
import { DialFace } from './Dial.tsx';
import { useKeyCapture, useWheelSteps } from './teclas.ts';
import './DayStrip.css';

export interface DayStripProps {
  value: { date: IsoDate; time?: Hhmm };
  today: IsoDate;
  subject: string;
  itemsFor: (date: IsoDate) => readonly DayItem[];
  onCommit: (result: DayStripResult) => void;
  onCancel: () => void;
  min?: IsoDate;
  now?: Hhmm;
  visibleDays?: number;
  active?: boolean;
  onChange?: (state: DayStripState) => void;
  onLegend?: (legend: DialLegend) => void;
}

const LEVELS = ['DIA', 'ORDEM', 'HORA'] as const;

export function DayStrip({
  value, today, subject, itemsFor, onCommit, onCancel, min = today, now, visibleDays = 9, active = true, onChange, onLegend,
}: DayStripProps) {
  const [state, setState] = useState<DayStripState>(() => initDayStrip({ date: value.date < min ? min : value.date }));
  const current = useRef(state);
  current.current = state;
  const strip = useRef<HTMLDivElement>(null);

  const context = (s: DayStripState): DayStripContext => ({ today, min, items: itemsFor(s.date), time: value.time, now });

  const apply = (input: DayStripInput): boolean => {
    const outcome = reduceDayStrip(current.current, input, context(current.current));
    if (outcome.state !== current.current) {
      current.current = outcome.state;
      setState(outcome.state);
    }
    if (outcome.done?.type === 'commit') onCommit(outcome.done.result);
    else if (outcome.done?.type === 'cancel') onCancel();
    return outcome.handled;
  };

  useKeyCapture(active, (key) => apply({ type: 'key', ...key }));
  useWheelSteps(strip, (steps) => apply({ type: 'scroll-days', days: steps }));

  useEffect(() => onChange?.(state), [state]); // eslint-disable-line react-hooks/exhaustive-deps
  const legendKey = JSON.stringify(dayStripLegend(state));
  useEffect(() => onLegend?.(dayStripLegend(state)), [legendKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // The window scrolls only when the chosen day nears its edge (see followWindow).
  const windowStart = useRef<IsoDate | undefined>(undefined);
  windowStart.current =
    windowStart.current === undefined
      ? stripWindow(state.date, visibleDays, min)[0]!
      : followWindow(windowStart.current, state.date, visibleDays, min);
  const days = Array.from({ length: visibleDays }, (_, i) => addDays(windowStart.current!, i));
  const items = itemsFor(state.date);
  const [year, month] = splitDate(state.date);
  const blocks = useMemo<DialBlock[]>(
    () => items.filter((item) => item.time !== undefined).map((item) => ({ start: item.time!, end: item.end, label: item.label, tone: item.kind })),
    [items],
  );
  const slotTime = state.level === 2 && state.dial ? dialTime(state.dial) : value.time;

  const rows: ({ kind: 'item'; item: DayItem; index: number } | { kind: 'slot' })[] = items.map((item, index) => ({ kind: 'item', item, index }));
  rows.splice(Math.min(state.slot, items.length), 0, { kind: 'slot' });

  return (
    <div className={`day-strip day-strip--level-${state.level}`}>
      <header className="day-strip__head">
        <span className="day-strip__month" key={`${year}-${month}`}>
          {MONTHS[month - 1]!.toUpperCase()} {year !== splitDate(today)[0] ? year : ''}
        </span>
        <ol className="day-strip__crumbs" aria-label="Nível">
          {LEVELS.map((label, level) => (
            <li key={label} className={level === state.level ? 'day-strip__crumb--on' : level < state.level ? 'day-strip__crumb--done' : undefined}>
              {label}
            </li>
          ))}
        </ol>
      </header>

      <div className="day-strip__row">
        <button type="button" className="day-strip__nav" aria-label="Semana anterior" tabIndex={-1} onClick={() => apply({ type: 'scroll-days', days: -7 })}>
          ‹
        </button>
        <div className="day-strip__days" ref={strip} role="listbox" aria-label="Dia">
          {days.map((date, i) => {
            const [, m, d] = splitDate(date);
            const wd = weekday(date);
            // Routine blocks repeat every day; the dots show what is particular to the day.
            const load = itemsFor(date).filter((item) => item.kind !== 'routine');
            const selected = date === state.date;
            const classes = [
              'day-strip__day',
              selected && 'day-strip__day--selected',
              date === today && 'day-strip__day--today',
              (wd === 0 || wd === 6) && 'day-strip__day--weekend',
              d === 1 && i > 0 && 'day-strip__day--month-start',
            ].filter(Boolean).join(' ');
            return (
              <button
                key={date}
                type="button"
                tabIndex={-1}
                role="option"
                aria-selected={selected}
                aria-label={dayLabel(date, today)}
                className={classes}
                onClick={() => apply({ type: 'pick-day', date })}
                onDoubleClick={() => apply({ type: 'key', key: 'Enter' })}
              >
                {d === 1 && i > 0 && <span className="day-strip__turn">{MONTHS_SHORT[m - 1]}</span>}
                <span className="day-strip__weekday">{date === today ? 'hoje' : WEEKDAYS_SHORT[wd]}</span>
                <span className="day-strip__number">{d}</span>
                <span className="day-strip__dots" aria-hidden="true">
                  {load.slice(0, 4).map((item) => (
                    <i key={item.id} className={`day-strip__dot day-strip__dot--${item.kind}`} />
                  ))}
                </span>
              </button>
            );
          })}
        </div>
        <button type="button" className="day-strip__nav" aria-label="Próxima semana" tabIndex={-1} onClick={() => apply({ type: 'scroll-days', days: 7 })}>
          ›
        </button>
      </div>

      {state.level >= 1 && (
        <div className="day-strip__levels">
          <section className="day-strip__order">
            <h3 className="day-strip__label">ORDEM EM {dayLabel(state.date, today).toUpperCase()}</h3>
            <ol className="day-strip__list">
              {rows.map((row) =>
                row.kind === 'slot' ? (
                  <li key="slot" className="day-strip__item day-strip__item--slot">
                    <span className="day-strip__time">{slotTime ?? ''}</span>
                    <span className="day-strip__title">▸ {subject}</span>
                  </li>
                ) : (
                  <li
                    key={row.item.id}
                    className={`day-strip__item day-strip__item--${row.item.kind}`}
                    onClick={() => apply({ type: 'pick-slot', index: row.index < state.slot ? row.index : row.index + 1 })}
                  >
                    <span className="day-strip__time">{row.item.time ?? ''}</span>
                    <span className="day-strip__title">{row.item.label}</span>
                  </li>
                ),
              )}
            </ol>
            {items.length === 0 && <p className="day-strip__empty">Dia livre</p>}
          </section>

          <section className="day-strip__clock">
            <h3 className="day-strip__label">HORA</h3>
            {state.level === 2 && state.dial ? (
              <DialFace state={state.dial} blocks={blocks} size={196} onInput={(input) => apply({ type: 'dial', input })} />
            ) : (
              <button type="button" tabIndex={-1} className="day-strip__open-dial" onClick={() => apply({ type: 'open-dial' })}>
                <span>{value.time ?? 'sem hora'}</span>
                <kbd>→</kbd>
              </button>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
