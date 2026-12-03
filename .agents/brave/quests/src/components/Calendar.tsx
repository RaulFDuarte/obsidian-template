import { useState, type DragEvent, type MouseEvent, type ReactNode } from 'react';
import { MONTHS, MONTHS_SHORT, WEEKDAYS_SHORT, splitDate, toMinutes, weekday, type IsoDate } from './tempo/datas.ts';
import { gridHours, isWeekend, rowWeek, sameMonth, VIEW_NAMES, VIEWS, type CalendarItem, type CalendarView } from '../calendar.ts';
import { MISSION_DRAG } from './Backlog.tsx';
import './Calendar.css';

/**
 * Hoje's week and month (calendar.ts decides what goes where; this file only
 * draws it and maps the mouse). Presentational, like the other columns.
 *
 * Mouse: a click picks a day or an item, a double click on a month day opens
 * its week, and a Tarefas card dropped on a day lands there (Alt = prazo).
 */

export interface CalendarCursor {
  date: IsoDate;
  /** The item selected in the day (-1 = the day itself). */
  index: number;
}

interface DropProps {
  /** A Tarefas card dropped on a day: its id, and Alt held (📅 instead of ⏳). */
  onDrop: (date: IsoDate, cardId: string, due: boolean) => void;
}

/** Day cells take a Tarefas card dragged over them. */
function useDropTarget({ onDrop }: DropProps) {
  const [over, setOver] = useState<IsoDate>();
  const props = (date: IsoDate) => ({
    onDragOver: (event: DragEvent) => {
      if (!event.dataTransfer.types.includes(MISSION_DRAG)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      if (over !== date) setOver(date);
    },
    onDragLeave: () => setOver((current) => (current === date ? undefined : current)),
    onDrop: (event: DragEvent) => {
      const id = event.dataTransfer.getData(MISSION_DRAG);
      setOver(undefined);
      if (!id) return;
      event.preventDefault();
      onDrop(date, id, event.altKey);
    },
  });
  return { over, props };
}

/** The HOJE heading with the view switch (Ctrl+←/→ on it) and the period on screen. */
export function CalendarHeader({ view, period, titled, onView }: { view: CalendarView; period?: string; titled?: boolean; onView: (view: CalendarView) => void }) {
  return (
    <header className={`calendar__header${titled ? ' calendar__header--titled' : ''}`}>
      <span className="section-label">HOJE</span>
      <span className="calendar__views" role="tablist" aria-label="Ver">
        {VIEWS.map((candidate) => (
          <button
            key={candidate}
            type="button"
            role="tab"
            aria-selected={candidate === view}
            className={`calendar__view${candidate === view ? ' calendar__view--on' : ''}`}
            onClick={() => onView(candidate)}
          >
            {VIEW_NAMES[candidate]}
          </button>
        ))}
      </span>
      {period && <span className="calendar__period">{period}</span>}
    </header>
  );
}

/** "30 nov - 6 dez", "1 - 7 dez". */
export function weekPeriod(dates: readonly IsoDate[]): string {
  const [, m1, d1] = splitDate(dates[0]!);
  const [, m2, d2] = splitDate(dates[dates.length - 1]!);
  return m1 === m2 ? `${d1} - ${d2} ${MONTHS_SHORT[m2 - 1]}` : `${d1} ${MONTHS_SHORT[m1 - 1]} - ${d2} ${MONTHS_SHORT[m2 - 1]}`;
}

export function monthPeriod(date: IsoDate): string {
  const [year, month] = splitDate(date);
  return `${MONTHS[month - 1]} ${year}`;
}

function ItemLine({ item, selected, compact, onClick }: { item: CalendarItem; selected: boolean; compact?: boolean; onClick?: (event: MouseEvent) => void }) {
  return (
    <li
      className={[
        'cal-item',
        `cal-item--${item.kind}`,
        item.due && 'cal-item--due',
        item.done && 'cal-item--done',
        selected && 'cal-item--selected',
        compact && 'cal-item--chip',
      ]
        .filter(Boolean)
        .join(' ')}
      onClick={onClick}
    >
      {item.time && <span className="cal-item__time">{item.time}</span>}
      <span className="cal-item__title">
        {item.due && <span className="cal-item__mark">📅 </span>}
        {item.kind === 'ghost' && item.scheduled && <span className="cal-item__mark">⏳ </span>}
        {item.title}
      </span>
    </li>
  );
}

const dayName = (date: IsoDate) => `${WEEKDAYS_SHORT[weekday(date)]} ${splitDate(date)[2]}`;

interface WeekProps extends DropProps {
  dates: readonly IsoDate[];
  itemsFor: (date: IsoDate) => CalendarItem[];
  today: IsoDate;
  /** The keyboard's place (only drawn while the section is active). */
  cursor?: CalendarCursor | undefined;
  onPick: (cursor: CalendarCursor) => void;
}

/** B (the default): one column per day, the items in order, the time as a label. */
export function WeekList({ dates, itemsFor, today, cursor, onPick, onDrop }: WeekProps) {
  const drop = useDropTarget({ onDrop });
  return (
    <ol className="week" style={{ gridTemplateColumns: `repeat(${dates.length}, minmax(0, 1fr))` }}>
      {dates.map((date) => {
        const items = itemsFor(date);
        const isCursor = cursor?.date === date;
        return (
          <li
            key={date}
            className={[
              'week__day',
              date === today && 'week__day--today',
              date < today && 'week__day--past',
              isWeekend(date) && 'week__day--weekend',
              isCursor && 'week__day--cursor',
              drop.over === date && 'week__day--drop',
            ]
              .filter(Boolean)
              .join(' ')}
            {...drop.props(date)}
          >
            <button type="button" className="week__head" onClick={() => onPick({ date, index: -1 })}>
              <span>{dayName(date)}</span>
              {date === today && <span className="week__today">hoje</span>}
            </button>
            <ul className="week__items">
              {items.map((item, index) => (
                <ItemLine key={item.key} item={item} selected={isCursor && cursor.index === index} onClick={() => onPick({ date, index })} />
              ))}
            </ul>
          </li>
        );
      })}
    </ol>
  );
}

/** Height of an item on the hour grid: blocks an hour, tasks half an hour. */
const SPAN_MIN = { block: 60, task: 30, ghost: 30 } as const;
const HOUR_REM = 2.6;

/** A (config "semana em grade"): days in columns, hours in rows; untimed items on top. */
export function WeekGrid({ dates, itemsFor, today, cursor, onPick, onDrop }: WeekProps) {
  const drop = useDropTarget({ onDrop });
  const all = dates.map((date) => itemsFor(date));
  const [first, last] = gridHours(all.flat().flatMap((item) => (item.time ? [item.time] : [])));
  const hours = Array.from({ length: last - first }, (_, index) => first + index);
  const top = (time: string) => ((toMinutes(time) - first * 60) / 60) * HOUR_REM;
  return (
    <div className="week-grid" style={{ gridTemplateColumns: `2.4rem repeat(${dates.length}, minmax(0, 1fr))` }}>
      <span />
      {dates.map((date) => (
        <button
          key={date}
          type="button"
          className={`week-grid__head${date === today ? ' week-grid__head--today' : ''}${cursor?.date === date ? ' week-grid__head--cursor' : ''}`}
          onClick={() => onPick({ date, index: -1 })}
        >
          {dayName(date)}
        </button>
      ))}
      <span className="week-grid__label">sem hora</span>
      {dates.map((date, column) => (
        <ul key={date} className="week-grid__untimed" {...drop.props(date)}>
          {all[column]!.map((item, index) =>
            item.time ? null : (
              <ItemLine key={item.key} item={item} compact selected={cursor?.date === date && cursor.index === index} onClick={() => onPick({ date, index })} />
            )
          )}
        </ul>
      ))}
      <ol className="week-grid__hours" style={{ height: `${hours.length * HOUR_REM}rem` }}>
        {hours.map((hour) => (
          <li key={hour} style={{ height: `${HOUR_REM}rem` }}>
            {String(hour).padStart(2, '0')}h
          </li>
        ))}
      </ol>
      {dates.map((date, column) => (
        <ul
          key={date}
          className={[
            'week-grid__day',
            date === today && 'week-grid__day--today',
            isWeekend(date) && 'week-grid__day--weekend',
            drop.over === date && 'week-grid__day--drop',
          ]
            .filter(Boolean)
            .join(' ')}
          style={{ height: `${hours.length * HOUR_REM}rem`, backgroundSize: `100% ${HOUR_REM}rem` }}
          {...drop.props(date)}
        >
          {all[column]!.map((item, index) =>
            item.time ? (
              <li
                key={item.key}
                className={`week-grid__slot week-grid__slot--${item.kind}${item.due ? ' week-grid__slot--due' : ''}${cursor?.date === date && cursor.index === index ? ' week-grid__slot--selected' : ''}`}
                style={{ top: `${top(item.time)}rem`, height: `${(SPAN_MIN[item.kind] / 60) * HOUR_REM - 0.15}rem` }}
                onClick={() => onPick({ date, index })}
              >
                <span className="cal-item__time">{item.time}</span> {item.due && '📅 '}
                {item.title}
              </li>
            ) : null
          )}
        </ul>
      ))}
    </div>
  );
}

interface MonthProps extends DropProps {
  weeks: readonly (readonly IsoDate[])[];
  /** Any day of the month on screen. */
  month: IsoDate;
  itemsFor: (date: IsoDate) => CalendarItem[];
  today: IsoDate;
  /** The keyboard's place: the day and the chip on it (-1 = only the day, as with the ghost). */
  cursor?: CalendarCursor | undefined;
  onPick: (cursor: CalendarCursor) => void;
  /** Double click (S on the keyboard): the day's week. */
  onOpenDay: (date: IsoDate) => void;
}

/** A grid of weeks, each as tall as its busiest day: every item is a chip, no "+N". */
export function MonthGrid({ weeks, month, itemsFor, today, cursor, onPick, onOpenDay, onDrop }: MonthProps) {
  const drop = useDropTarget({ onDrop });
  return (
    <div className="month">
      <div className="month__row month__row--head">
        <span className="month__week" aria-hidden="true" />
        {weeks[0]!.map((date) => (
          <span key={date} className={`month__weekday${isWeekend(date) ? ' month__weekday--weekend' : ''}`}>
            {WEEKDAYS_SHORT[weekday(date)]}
          </span>
        ))}
      </div>
      {weeks.map((week) => (
        <div key={week[0]} className="month__row">
          <span className="month__week" title="semana do ano">
            {rowWeek(week)}
          </span>
          {week.map((date) => {
            const items = itemsFor(date);
            return (
              <div
                key={date}
                className={[
                  'month__day',
                  !sameMonth(date, month) && 'month__day--other',
                  isWeekend(date) && 'month__day--weekend',
                  date === today && 'month__day--today',
                  date < today && 'month__day--past',
                  cursor?.date === date && 'month__day--cursor',
                  drop.over === date && 'month__day--drop',
                ]
                  .filter(Boolean)
                  .join(' ')}
                onClick={() => onPick({ date, index: 0 })}
                onDoubleClick={() => onOpenDay(date)}
                {...drop.props(date)}
              >
                <span className="month__number">{splitDate(date)[2]}</span>
                <ul className="month__chips">
                  {items.map((item, index) => (
                    <ItemLine
                      key={item.key}
                      item={item}
                      compact
                      selected={cursor?.date === date && cursor.index === index}
                      onClick={(event) => {
                        event.stopPropagation();
                        onPick({ date, index });
                      }}
                    />
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** The calendar column: header, then the view's body. */
export function CalendarColumn({ header, children, active }: { header: ReactNode; children: ReactNode; active: boolean }) {
  return (
    <section className={`calendar${active ? ' calendar--active' : ''}`}>
      {header}
      {children}
    </section>
  );
}
