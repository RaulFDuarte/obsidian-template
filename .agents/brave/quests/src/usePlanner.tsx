/**
 * Creating and scheduling (the L7 front): the sheets over the page and what
 * they write.
 *
 * - `openCreator(text?)`: the mission creator (Q, or Enter on the TAREFAS heading), the line starting with `text`.
 * - `schedule(item)`: A on a scheduled mission or task in Hoje: the DayStrip, with the
 *   order in the day (level 1) and the time (level 2). Writes ⏳ (and the time) in
 *   Projetos, and the day's manual order when a place in it was chosen.
 * - `postponeBlock(blockId)`: A on a routine block: the relative Dial (Enter = +30 min),
 *   today only (the service keeps it in the routine's state).
 * - `pickVariant(blockId)`: "Qual variante?", by keyboard.
 *
 * While a sheet is open (`open`), it owns the keyboard: the page passes `paused` to
 * the layout. `element` goes after the page.
 */

import { useState, type ReactNode } from 'react';
import { MissionCreator } from './components/MissionCreator.tsx';
import { VariantPicker } from './components/VariantPicker.tsx';
import { Sheet } from './components/Sheet.tsx';
import { DayStrip } from './components/tempo/DayStrip.tsx';
import { Dial } from './components/tempo/Dial.tsx';
import type { DayStripResult } from './components/tempo/dayStrip.ts';
import { createMission, scheduleMissionAt, setDayOrder, type NewMission, type Projects } from './flowBrave.ts';
import { dayItems, orderWithInsert, postponeBase, ROUTINE_PREFIX } from './planner.ts';
import type { Legend } from './sections.ts';
import type { Block } from './types.ts';

/** A scheduled item of Hoje: its id (the `t-` of the agenda works), title and current time. */
export interface SchedulableItem {
  id: string;
  title: string;
  time?: string;
}

type PlannerSheet =
  | { kind: 'creator'; text?: string }
  | { kind: 'schedule'; item: SchedulableItem }
  | { kind: 'postpone'; blockId: string }
  | { kind: 'variant'; blockId: string };

interface PlannerOptions {
  today: string;
  blocks: readonly Block[];
  /** The missions of Projetos (useProjects, shared with the calendar); undefined while loading. */
  projects: Projects | undefined;
  reloadProjects: () => void;
  setVariant: (blockId: string, variantId: string) => void;
  postponeBlock: (blockId: string, time: string) => void;
  /** Something was written in Projetos: Hoje and Tarefas read again. */
  onChanged: () => void;
  onNotice: (text: string | undefined) => void;
}

const hhmm = (date: Date) => `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
/** The agenda's ids carry the `t-` of the service's task sources; Projetos' don't. */
const bareId = (id: string) => id.replace(/^t-/, '');

export function usePlanner(options: PlannerOptions) {
  const { today, blocks, projects, onNotice } = options;
  const [sheet, setSheet] = useState<PlannerSheet>();
  const [legend, setLegend] = useState<Legend>([]);
  const close = () => setSheet(undefined);

  const open = (next: PlannerSheet) => {
    if (next.kind !== 'variant') options.reloadProjects();
    setLegend([]);
    setSheet(next);
  };

  const changed = () => {
    options.onChanged();
    options.reloadProjects();
  };

  /** Puts `id` at `position` among the day's missions and saves that order. */
  const saveOrder = async (date: string, position: DayStripResult['position'], id: string, excludeId?: string) => {
    if (!position) return;
    const ids = orderWithInsert(dayItems(date, today, projects, blocks, excludeId), position.index, id);
    const result = await setDayOrder(date, ids);
    if (!result.ok) onNotice(`Não consegui gravar a ordem do dia: ${result.warnings.join(' ')}`);
  };

  const create = async (mission: NewMission, position?: DayStripResult['position']): Promise<boolean> => {
    const result = await createMission(mission);
    if (!result.ok) {
      onNotice(`Não consegui criar "${mission.text}": ${result.warnings.join(' ')}`);
      return false;
    }
    if (mission.scheduled && result.id) await saveOrder(mission.scheduled, position, result.id);
    onNotice(undefined);
    changed();
    return true;
  };

  const schedule = async (item: SchedulableItem, choice: DayStripResult) => {
    close();
    const id = bareId(item.id);
    const result = await scheduleMissionAt(id, choice.date, choice.time);
    if (!result.ok) return onNotice(`Não consegui agendar "${item.title}": ${result.warnings.join(' ')}`);
    await saveOrder(choice.date, choice.position, result.id ?? id, id);
    changed();
  };

  const block = sheet && (sheet.kind === 'postpone' || sheet.kind === 'variant') ? blocks.find((other) => other.id === sheet.blockId) : undefined;
  const now = hhmm(new Date());

  let element: ReactNode = null;
  if (sheet?.kind === 'creator') {
    element = <MissionCreator today={today} now={now} {...(sheet.text ? { textoInicial: sheet.text } : {})} projects={projects} blocks={blocks} onCreate={create} onClose={close} />;
  } else if (sheet?.kind === 'schedule') {
    const { item } = sheet;
    element = (
      <Sheet label="AGENDAR" title={item.title} legend={legend} onDismiss={close} wide>
        <DayStrip
          value={{ date: today, ...(item.time ? { time: item.time } : {}) }}
          today={today}
          now={now}
          subject={item.title}
          itemsFor={(date) => dayItems(date, today, projects, blocks, bareId(item.id))}
          onCommit={(choice) => void schedule(item, choice)}
          onCancel={close}
          onLegend={setLegend}
          visibleDays={11}
        />
      </Sheet>
    );
  } else if (sheet?.kind === 'postpone' && block) {
    const from = postponeBase(block.scheduledStart, now);
    element = (
      <Sheet label={block.label.toUpperCase()} title={`Adiar só hoje · ${block.originalStart ?? block.scheduledStart}`} legend={legend} onDismiss={close}>
        <div className="sheet__center">
          <Dial
            mode="relative"
            from={from}
            blocks={dayItems(today, today, projects, blocks, `${ROUTINE_PREFIX}${block.id}`)
              .filter((item) => item.time !== undefined)
              .map((item) => ({ start: item.time!, label: item.label, tone: item.kind }))}
            onCommit={({ time }) => {
              close();
              options.postponeBlock(block.id, time);
            }}
            onCancel={close}
            onLegend={setLegend}
          />
        </div>
      </Sheet>
    );
  } else if (sheet?.kind === 'variant' && block) {
    element = (
      <VariantPicker
        block={block}
        onSelect={(variantId) => {
          close();
          options.setVariant(block.id, variantId);
        }}
        onCancel={close}
      />
    );
  }

  return {
    /** A sheet has the keyboard. */
    open: element !== null,
    element,
    /** `text`: what the line starts with (Q with another day selected in Hoje: "21/12 "). */
    openCreator: (text?: string) => open({ kind: 'creator', ...(text ? { text } : {}) }),
    schedule: (item: SchedulableItem) => open({ kind: 'schedule', item }),
    postponeBlock: (blockId: string) => open({ kind: 'postpone', blockId }),
    pickVariant: (blockId: string) => open({ kind: 'variant', blockId }),
  } as const;
}
