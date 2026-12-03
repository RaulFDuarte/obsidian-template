import { useState } from 'react';
import { Sheet } from './Sheet.tsx';
import { DayStrip } from './tempo/DayStrip.tsx';
import { addDays, type IsoDate } from './tempo/datas.ts';
import type { Legend } from '../sections.ts';

interface FocusPostponeProps {
  title: string;
  today: IsoDate;
  /** The day it opens on: the step of the postpone ladder. */
  suggested: IsoDate;
  /** The day (and time, if one was set) was chosen (Enter): the caller writes, ends the focus and closes. */
  onConfirm: (reviewOn: string) => void;
  onCancel: () => void;
}

const noItems = () => [];

/**
 * "Adiar" in focus (the page's and the popup's): the same day strip as A in
 * Hoje, asking for the day before anything is written. Tomorrow is the first
 * day on offer: postponing to today is not postponing.
 */
export function FocusPostpone({ title, today, suggested, onConfirm, onCancel }: FocusPostponeProps) {
  const [legend, setLegend] = useState<Legend>([]);
  return (
    <Sheet label="ADIAR" title={title} legend={legend} onDismiss={onCancel} wide>
      <DayStrip
        value={{ date: suggested }}
        today={today}
        min={addDays(today, 1)}
        subject={title}
        itemsFor={noItems}
        onCommit={(choice) => onConfirm(choice.time ? `${choice.date} ${choice.time}` : choice.date)}
        onCancel={onCancel}
        onLegend={setLegend}
        visibleDays={11}
      />
    </Sheet>
  );
}
