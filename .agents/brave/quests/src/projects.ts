/**
 * Rules of the Projetos screen, in plain TS (no DOM): which rows the detail
 * shows, where Shift+↑↓ and Shift+←→ send a mission (among its siblings, a level
 * in or out), where M sends it, how projects (areas) are ordered, marked and
 * finished, how a date reads, and the day's list the day strip shows. The data is the `projetos` source's tree
 * (vaultApi.ts), with no knowledge of where a mission is stored.
 */

import type { Area, Mission, MissionChild, Projects } from './vaultApi.ts';
import type { AreaOption, DayItem } from './components/tempo/index.ts';

export const isMission = (child: MissionChild): child is Mission => child.kind === 'mission';

/** One line of the area's detail: a mission at a depth (0 = right under the area). */
export interface Row {
  mission: Mission;
  depth: number;
  /** The epic it sits in, if any. */
  parent?: Mission;
  /** It has missions below (an epic), shown or not. */
  hasChildren: boolean;
  expanded: boolean;
}

const childMissions = (mission: Mission) => mission.children.filter(isMission);

/**
 * The rows of an area: its missions in file order, an epic's missions under it
 * while it is expanded. Done missions only with `showDone` (an open epic with
 * done ones still counts them).
 */
export function visibleRows(area: Area, expanded: ReadonlySet<string>, showDone: boolean): Row[] {
  const rows: Row[] = [];
  const walk = (children: MissionChild[], depth: number, parent?: Mission) => {
    for (const mission of children.filter(isMission)) {
      if (mission.done && !showDone) continue;
      const below = childMissions(mission).filter((child) => showDone || !child.done);
      const isExpanded = below.length > 0 && expanded.has(mission.id);
      rows.push({ mission, depth, hasChildren: below.length > 0, expanded: isExpanded, ...(parent ? { parent } : {}) });
      if (isExpanded) walk(mission.children, depth + 1, mission);
    }
  };
  walk(area.missions, 0);
  return rows;
}

/** Every mission of the vault, depth first, with its area and epic (for the palette and lookups). */
export function allMissions(projects: Projects): { mission: Mission; area: Area; parent?: Mission }[] {
  const out: { mission: Mission; area: Area; parent?: Mission }[] = [];
  const walk = (children: MissionChild[], area: Area, parent?: Mission) => {
    for (const mission of children.filter(isMission)) {
      out.push({ mission, area, ...(parent ? { parent } : {}) });
      walk(mission.children, area, mission);
    }
  };
  projects.areas.forEach((area) => walk(area.missions, area));
  return out;
}

export function findMission(projects: Projects, id: string) {
  const bare = id.replace(/^t-/, '');
  return allMissions(projects).find((entry) => entry.mission.id === bare);
}

/** The epics above a mission, outermost first (to expand them when it is selected from elsewhere). */
export function epicsAbove(projects: Projects, id: string): string[] {
  const chain: string[] = [];
  let entry = findMission(projects, id);
  while (entry?.parent) {
    chain.unshift(entry.parent.id);
    entry = findMission(projects, entry.parent.id);
  }
  return chain;
}

/**
 * Where Shift+↑ (-1) or Shift+↓ (+1) moves the mission: before the previous
 * visible sibling or after the next one. Undefined at either end.
 */
export function reorderTarget(rows: readonly Row[], id: string, direction: -1 | 1): { before: string } | { after: string } | undefined {
  const row = rows.find((candidate) => candidate.mission.id === id);
  if (!row) return undefined;
  const siblings = rows.filter((candidate) => candidate.depth === row.depth && candidate.parent?.id === row.parent?.id);
  const neighbour = siblings[siblings.indexOf(row) + direction];
  if (!neighbour) return undefined;
  return direction < 0 ? { before: neighbour.mission.id } : { after: neighbour.mission.id };
}

/**
 * Shift+→: the mission becomes the last subtask of the visible sibling right
 * above it (an epic closed or open). Undefined for the first of its list.
 */
export function indentTarget(rows: readonly Row[], id: string): { epic: string } | undefined {
  const row = rows.find((candidate) => candidate.mission.id === id);
  if (!row) return undefined;
  const siblings = rows.filter((candidate) => candidate.depth === row.depth && candidate.parent?.id === row.parent?.id);
  const above = siblings[siblings.indexOf(row) - 1];
  return above ? { epic: above.mission.id } : undefined;
}

/** Shift+←: the mission goes up a level, right after the mission that held it. Undefined at the top. */
export function outdentTarget(rows: readonly Row[], id: string): { after: string } | undefined {
  const parent = rows.find((candidate) => candidate.mission.id === id)?.parent;
  return parent ? { after: parent.id } : undefined;
}

/** The epics of an area at any depth: missions with missions below them. */
const epicsOf = (children: MissionChild[]): Mission[] =>
  children.filter(isMission).flatMap((mission) => (mission.children.some(isMission) ? [mission, ...epicsOf(mission.children)] : []));

/**
 * Where M can send a mission: every area and every epic, except the mission
 * itself and what is inside it. Epics carry their area's name in `area`, as the
 * creator's area search does, so one list serves both.
 */
export function moveTargets(projects: Projects, id: string): AreaOption[] {
  const inside = new Set<string>();
  const collect = (mission: Mission) => {
    inside.add(mission.id);
    mission.children.filter(isMission).forEach(collect);
  };
  const own = findMission(projects, id)?.mission;
  if (own) collect(own);
  return projects.areas.flatMap((area) => [
    { id: area.id, label: areaLabel(area) },
    ...epicsOf(area.missions)
      .filter((epic) => !inside.has(epic.id))
      .map((epic) => ({ id: epic.id, label: epic.title, area: areaLabel(area) })),
  ]);
}

/** An area's name; the loose tasks before the first heading are "Sem Categoria". */
export const areaLabel = (area: Area) => area.name || 'Sem Categoria';

/** A project (area) whose tasks are all done: it turns green and Del sends it to the Arquivo. */
export const isProjectDone = (area: Area) => area.counts.done > 0 && area.counts.open === 0;

/** Shift+↑↓ in the list of projects: before the previous or after the next one. Undefined at either end. */
export function areaReorderTarget(areas: readonly Area[], id: string, direction: -1 | 1): { before: string } | { after: string } | undefined {
  const at = areas.findIndex((area) => area.id === id);
  const neighbour = at < 0 ? undefined : areas[at + direction];
  if (!neighbour) return undefined;
  return direction < 0 ? { before: neighbour.id } : { after: neighbour.id };
}

/** Space or Ctrl+click on a project: the marks with this one flipped. */
export function toggleMark(marks: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(marks);
  if (!next.delete(id)) next.add(id);
  return next;
}

/** The marked projects that still exist, in the list's order (what G groups). */
export const markedAreas = (areas: readonly Area[], marks: ReadonlySet<string>): Area[] => areas.filter((area) => marks.has(area.id));

/** Where Q creates a mission from the selected row: inside an epic, next to the row's own epic, or in the area. */
export function createTarget(area: Area, row: Row | undefined): { area: string } | { epic: string; title: string } {
  if (row?.hasChildren || row?.mission.epic) return { epic: row.mission.id, title: row.mission.title };
  if (row?.parent) return { epic: row.parent.id, title: row.parent.title };
  return { area: area.id };
}

const WEEKDAYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

const epochDay = (iso: string) => Math.round(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86400000);

/** A date as the cards read it: "hoje", "amanhã", "ontem", "sex" within the week, "19/12", or "19/12/27" in another year. */
export function shortDate(iso: string, today: string): string {
  const diff = epochDay(iso) - epochDay(today);
  if (diff === 0) return 'hoje';
  if (diff === 1) return 'amanhã';
  if (diff === -1) return 'ontem';
  if (diff > 1 && diff < 7) return WEEKDAYS[new Date(`${iso}T12:00:00Z`).getUTCDay()]!;
  const [year, month, day] = iso.split('-');
  return `${day}/${month}${year === today.slice(0, 4) ? '' : `/${year!.slice(2)}`}`;
}

export const isLate = (iso: string | undefined, today: string) => iso !== undefined && iso < today;

/**
 * The list of a day for the day strip's level 1: missions scheduled (⏳) on it,
 * in the manual order of that day, then by time, then as in the file. The
 * mission being scheduled is left out.
 */
export function dayItems(projects: Projects, date: string, without: string): DayItem[] {
  const order = projects.order[date] ?? [];
  const rank = (id: string) => {
    const at = order.indexOf(id);
    return at < 0 ? Number.MAX_SAFE_INTEGER : at;
  };
  return allMissions(projects)
    .map(({ mission }) => mission)
    .filter((mission) => mission.scheduled === date && mission.open && mission.id !== without)
    .map((mission, index) => ({ mission, index }))
    .sort((a, b) => rank(a.mission.id) - rank(b.mission.id) || (a.mission.time ?? '99').localeCompare(b.mission.time ?? '99') || a.index - b.index)
    .map(({ mission }) => ({
      id: mission.id,
      label: mission.title,
      kind: mission.group ? ('mission' as const) : ('task' as const),
      ...(mission.time ? { time: mission.time } : {}),
    }));
}

/** The day's new order after the strip put `id` at `index` of `items` (the list without it). */
export function orderWith(items: readonly DayItem[], id: string, index: number): string[] {
  const ids = items.map((item) => item.id);
  ids.splice(Math.max(0, Math.min(index, ids.length)), 0, id);
  return ids;
}
