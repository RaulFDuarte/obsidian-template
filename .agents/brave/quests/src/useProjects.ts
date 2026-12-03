/**
 * The missions of Projetos (fonte `projetos`), shared by Hoje's calendar and
 * the selected cards of Hoje and Tarefas, which grow to show a mission's
 * sub-items or, for a group, the first tabs its note keeps (fetched once per
 * note, when a card first asks).
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchNoteTabs, fetchProjects, type ProjectMission, type Projects } from './flowBrave.ts';
import type { CardDetails } from './components/CardDetails.tsx';

/** Where a group's note lives (fontes/missoes.mjs: the note's file name is the group's title). */
const groupNote = (title: string) => `Prática/Tarefas/Brave/${title}.md`;

export function useProjects(enabled: boolean) {
  const [projects, setProjects] = useState<Projects | undefined | 'loading'>('loading');
  const [tabs, setTabs] = useState<ReadonlyMap<string, string[] | 'loading'>>(new Map());
  const wanted = useRef(new Set<string>());

  const reload = useCallback(() => {
    void fetchProjects().then(setProjects);
  }, []);
  useEffect(() => {
    if (enabled) reload();
  }, [enabled, reload]);

  // Notes asked for during the last render: fetched once each.
  useEffect(() => {
    if (wanted.current.size === 0) return;
    const notes = [...wanted.current];
    wanted.current.clear();
    setTabs((current) => new Map([...current, ...notes.map((note) => [note, 'loading'] as const)]));
    for (const note of notes) {
      void fetchNoteTabs(note).then((found) => setTabs((current) => new Map(current).set(note, found ?? [])));
    }
  });

  const missions = projects !== 'loading' && projects !== undefined ? projects.missions : [];
  const byId = new Map(missions.map((mission) => [mission.id, mission]));
  const byGroup = new Map(missions.flatMap((mission) => (mission.group ? [[mission.group, mission] as const] : [])));

  const tabsOf = (note: string): CardDetails => {
    const found = tabs.get(note);
    if (found === undefined) wanted.current.add(note);
    return found === undefined || found === 'loading' ? { kind: 'loading' } : { kind: 'tabs', tabs: found };
  };

  /** A mission's sub-items; a group with none shows its note's first tabs. */
  const details = (mission: ProjectMission | undefined, group?: string): CardDetails | undefined => {
    if (mission && mission.children.length > 0) return { kind: 'items', items: mission.children };
    const note = mission?.group ? (mission.note ?? groupNote(mission.group)) : group ? groupNote(group) : undefined;
    return note ? tabsOf(note) : undefined;
  };

  return {
    projects,
    setProjects,
    reload,
    byId,
    byGroup,
    /** By projetos id (Hoje's agenda and calendar). */
    detailsForMission: (id: string) => details(byId.get(id)),
    /** A Tarefas card: a task by its id ("t-<id>"), a group by its title. */
    detailsForCard: (card: { id: string; kind?: 'task' | 'group' | undefined; title: string }) =>
      card.kind === 'task' ? details(byId.get(card.id.replace(/^t-/, ''))) : details(byGroup.get(card.title), card.title),
  } as const;
}
