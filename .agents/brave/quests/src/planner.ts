/**
 * Rules of creating and scheduling (the L7 front), in plain TS: what the creator
 * makes of its line and chips, what a day looks like to the DayStrip, how a
 * new position becomes the day's manual order, and where a routine block is
 * postponed from. The screens (MissionCreator, usePlanner) only draw this.
 *
 * API
 * - `areaOptions(projects)`: areas and open epics as the parser's and the area chip's
 *   AreaOption list; `areaTarget(option, projects)` turns a choice back into `{ area, epic? }`.
 * - `creatorDraft(text, overrides, { today, areas })`: the line parsed, with the chips'
 *   overrides on top: `{ title, kind, date?, time?, area?, extraDeadline?, parsed }`.
 * - `toggleKind(draft, overrides)`: Space on the date chip (⏳ Agendar ↔ 📅 Prazo).
 * - `creatorMission(draft, projects)`: the `createMission` body, or undefined without a title.
 * - `dayItems(date, today, projects, blocks, excludeId?)`: the DayStrip's list of a day.
 * - `orderWithInsert(items, index, id)`: the day's mission ids with `id` at the slot `index`.
 * - `postponeBase(start, now)`: where the relative dial starts for a routine block.
 */

import { parseMission, type ParsedMission } from './components/tempo/parser.ts';
import { fromMinutes, toMinutes, type Hhmm, type IsoDate } from './components/tempo/datas.ts';
import type { AreaOption } from './components/tempo/areas.ts';
import type { DayItem, DayStripResult } from './components/tempo/dayStrip.ts';
import type { NewMission, Projects } from './flowBrave.ts';
import type { Block } from './types.ts';

// --- Areas ------------------------------------------------------------------

/** Areas (label = name without emoji) and the open epics inside them (label = title, area = area name). */
export function areaOptions(projects: Pick<Projects, 'areas' | 'missions'>): AreaOption[] {
  const names = new Map(projects.areas.map((area) => [area.id, area.name]));
  return [
    ...projects.areas.map((area) => ({ id: area.id, label: area.name })),
    ...projects.missions
      .filter((mission) => mission.epic && mission.open && names.has(mission.areaId))
      .map((mission) => ({ id: mission.id, label: mission.title, area: names.get(mission.areaId)! })),
  ];
}

/** Where a chosen option files the mission: an area, or an epic and its area. */
export function areaTarget(option: AreaOption, projects: Pick<Projects, 'missions'>): { area: string; epic?: string } | undefined {
  if (option.area === undefined) return { area: option.id };
  const epic = projects.missions.find((mission) => mission.id === option.id);
  return epic ? { area: epic.areaId, epic: epic.id } : undefined;
}

/** "Saúde" or "Graduação UFABC › TCC", as the chip shows it. */
export const areaLabel = (option: AreaOption) => (option.area === undefined ? option.label : `${option.area} › ${option.label}`);

// --- The creator ----------------------------------------------------------------

export type DateKind = 'scheduled' | 'deadline';

/** What the chips changed by hand; each wins over what the line says. `null` = cleared on the chip. */
export interface CreatorOverrides {
  kind?: DateKind;
  date?: IsoDate | null;
  time?: Hhmm | null;
  area?: AreaOption | null;
  /** Where in the chosen day (the DayStrip's level 1), for the day's manual order. */
  position?: DayStripResult['position'];
}

export interface CreatorDraft {
  title: string;
  /** What the date chip is: ⏳ Agendar or 📅 Prazo. */
  kind: DateKind;
  date?: IsoDate;
  time?: Hhmm;
  area?: AreaOption;
  /** "sexta até dia 12": the chip holds the ⏳, the 📅 rides along as typed. */
  extraDeadline?: IsoDate;
  parsed: ParsedMission;
}

export function creatorDraft(
  text: string,
  overrides: CreatorOverrides,
  options: { today: IsoDate; areas: readonly AreaOption[] },
): CreatorDraft {
  const parsed = parseMission(text, options);
  const parsedKind: DateKind = parsed.scheduled === undefined && parsed.deadline !== undefined ? 'deadline' : 'scheduled';
  const parsedDate = parsed.scheduled ?? parsed.deadline;
  const kind = overrides.kind ?? parsedKind;
  const date = overrides.date !== undefined ? overrides.date ?? undefined : parsedDate;
  const time = overrides.time !== undefined ? overrides.time ?? undefined : parsed.time;
  const area = overrides.area !== undefined ? overrides.area ?? undefined : parsed.area?.option;
  const extraDeadline = kind === 'scheduled' && parsed.scheduled !== undefined && date !== undefined ? parsed.deadline : undefined;
  return {
    title: parsed.title,
    kind,
    parsed,
    ...(date !== undefined ? { date } : {}),
    ...(time !== undefined ? { time } : {}),
    ...(area !== undefined ? { area } : {}),
    ...(extraDeadline !== undefined ? { extraDeadline } : {}),
  };
}

/** Space on the date chip: the same date, read as the other kind. */
export function toggleKind(draft: CreatorDraft, overrides: CreatorOverrides): CreatorOverrides {
  return { ...overrides, kind: draft.kind === 'scheduled' ? 'deadline' : 'scheduled' };
}

/** The `createMission` body, or undefined when there is no title to create. */
export function creatorMission(draft: CreatorDraft, projects: Pick<Projects, 'missions'>): NewMission | undefined {
  if (!draft.title) return undefined;
  const target = draft.area ? areaTarget(draft.area, projects) : undefined;
  return {
    text: draft.title,
    ...(target?.area ? { area: target.area } : {}),
    ...(target?.epic ? { epic: target.epic } : {}),
    ...(draft.date && draft.kind === 'scheduled' ? { scheduled: draft.date } : {}),
    ...(draft.date && draft.kind === 'deadline' ? { deadline: draft.date } : {}),
    ...(draft.extraDeadline ? { deadline: draft.extraDeadline } : {}),
    ...(draft.time ? { time: draft.time } : {}),
  };
}

// --- A day, as the DayStrip sees it --------------------------------------------------

/** Routine blocks in a day's list carry this prefix: they are never part of the manual order. */
export const ROUTINE_PREFIX = 'rotina:';

/**
 * The day's list for the DayStrip: the routine blocks (every day; today's postponed time
 * only today) and the open missions due that day (⏳, or 📅 without ⏳; on today, the
 * overdue ones too, as Hoje shows them), without the one being scheduled. Timed items by
 * time, then the untimed ones in the day's manual order.
 */
export function dayItems(
  date: IsoDate,
  today: IsoDate,
  projects: Pick<Projects, 'missions' | 'order'> | undefined,
  blocks: readonly Block[],
  excludeId?: string,
): DayItem[] {
  const due = (day: string | undefined) => day !== undefined && (date === today ? day <= today : day === date);
  const manual = projects?.order[date] ?? [];
  const rank = (id: string) => {
    const at = manual.indexOf(id);
    return at < 0 ? manual.length : at;
  };
  const items: (DayItem & { rank: number; index: number })[] = [
    ...blocks.filter((block) => `${ROUTINE_PREFIX}${block.id}` !== excludeId).map((block, index) => ({
      id: `${ROUTINE_PREFIX}${block.id}`,
      label: block.label,
      kind: 'routine' as const,
      time: date === today ? block.scheduledStart : (block.originalStart ?? block.scheduledStart),
      rank: -1,
      index,
    })),
    ...(projects?.missions ?? [])
      .filter((mission) => mission.open && mission.id !== excludeId && (due(mission.scheduled) || (mission.scheduled === undefined && due(mission.due))))
      .map((mission, index) => ({
        id: mission.id,
        label: mission.title,
        kind: mission.group ? ('mission' as const) : ('task' as const),
        ...(mission.time ? { time: mission.time } : {}),
        rank: rank(mission.id),
        index: blocks.length + index,
      })),
  ];
  items.sort((a, b) => {
    const ta = a.time ?? '99:99';
    const tb = b.time ?? '99:99';
    return ta < tb ? -1 : ta > tb ? 1 : a.rank - b.rank || a.index - b.index;
  });
  return items.map(({ rank: _rank, index: _index, ...item }) => item);
}

/** The day's mission ids (routine left out) with `id` put at slot `index` of `items`. */
export function orderWithInsert(items: readonly DayItem[], index: number, id: string): string[] {
  const at = Math.max(0, Math.min(items.length, index));
  return [...items.slice(0, at).map((item) => item.id), id, ...items.slice(at).map((item) => item.id)].filter(
    (other) => !other.startsWith(ROUTINE_PREFIX),
  );
}

/** A block is postponed from its time or, once that has passed, from now (rounded up to 5 min). */
export function postponeBase(start: Hhmm, now: Hhmm): Hhmm {
  const later = Math.max(toMinutes(start), Math.ceil(toMinutes(now) / 5) * 5);
  return fromMinutes(Math.min(later, 23 * 60 + 55));
}
