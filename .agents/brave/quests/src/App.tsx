import { useEffect, useRef, useState } from 'react';
import { QuestScreen } from './components/QuestScreen.tsx';
import { Dashboard } from './components/Dashboard.tsx';
import { Home } from './components/Home.tsx';
import { ConfigOverlay } from './components/ConfigOverlay.tsx';
import { FocusScreen } from './components/FocusScreen.tsx';
import { FocusPostpone } from './components/FocusPostpone.tsx';
import { createQuestSession, currentQuest, applyQuestAction, isSessionComplete, queueFromVariant, toggleDone } from './questSession.ts';
import { getActiveVariant, nextVariantId } from './blockVariant.ts';
import { selectQuestsForBlock, minutesLate, neglectMotivation, isBlockActiveNow } from './rulesEngine.ts';
import { asQuest, isHighPriority, localDate, PRIORITY_DEFAULT } from './backlog.ts';
import { ackFocusReturn, fetchFocusReturn, fetchProjects, isInsideExtension } from './flowBrave.ts';
import { activeSections, useConfig } from './useConfig.ts';
import { useRoutine } from './useRoutine.ts';
import { useFocus } from './useFocus.ts';
import { useMissions } from './useMissions.tsx';
import { useToday } from './useToday.tsx';
import { useVideos } from './useVideos.tsx';
import { useDaily } from './useDaily.tsx';
import { useFavorites } from './useFavorites.ts';
import { useWeather } from './useWeather.ts';
import { useTop } from './useTop.tsx';
import { usePlanner } from './usePlanner.tsx';
import { useProjects } from './useProjects.ts';
import { localeFirstDay } from './calendar.ts';
import { projectId } from './useToday.tsx';
import { FAVORITES_MIN } from './favorites.ts';
import { takeBacklogTurn } from './storage.ts';
import { useOverlays } from './useOverlays.tsx';
import type { CenterModel, Legend, SectionModel } from './sections.ts';
import type { Block, Quest } from './types.ts';

type AppPhase = { kind: 'home' } | { kind: 'in-session'; blockId: string; session: ReturnType<typeof createQuestSession>; total: number };

const FOCUS_LEGEND: Legend = [
  [['↑', '↓'], 'escolher'],
  [['Enter'], 'acionar'],
  [['Esc'], 'encerrar'],
  [['A'], 'adiar'],
  [['G'], 'ir ao grupo'],
  [['I'], 'nota'],
];

const BLOCK_LEGEND: Legend = [
  [['↑', '↓'], 'escolher'],
  [['C'], 'concluir'],
  [['Enter'], 'iniciar bloco'],
  [['A'], 'adiar'],
  [['V'], 'próxima variante'],
  [['Shift', 'V'], 'escolher variante'],
  [['Esc'], 'mosaico'],
];

/** A block's quests as the page lists them (waiting ones apart, as in Dashboard). */
const questsOf = (block: Block, questsById: ReadonlyMap<string, Quest>) =>
  getActiveVariant(block)
    .questIds.map((id) => questsById.get(id))
    .filter((quest): quest is Quest => quest !== undefined && quest.status !== 'waiting');
const isOpen = (quest: Quest) => quest.status === 'pending' || quest.status === 'snoozed';

// Entry points of the global keys for the fronts that plug into the home (L7: the mission creator;
// L8: Projetos, Notas e recursos and the palette). Each is a stub until its front replaces it.

export function App() {
  const { config, save } = useConfig();
  const sections = activeSections(config);
  const on = new Set(sections.map((section) => section.id));
  const [today] = useState(() => localDate(new Date()));
  const [turn] = useState(() => (isInsideExtension() ? takeBacklogTurn(today) : 0));
  const [notice, setNotice] = useState<string>();
  /** The config overlay, and where it opens (Enter on the weather: at the city). */
  const [configOpen, setConfigOpen] = useState<false | 'main' | 'city'>(false);
  const noteRef = useRef<HTMLInputElement>(null);

  const routine = useRoutine(on.has('hoje'));
  const { questsById } = routine;
  const [phase, setPhase] = useState<AppPhase>({ kind: 'home' });
  const [blockSelected, setBlockSelected] = useState(0);
  const [focusSelected, setFocusSelected] = useState(0);
  // Esc on the open routine goes back to the mosaic, in this tab only: a new tab still opens on it.
  const [routineHidden, setRoutineHidden] = useState(false);
  // A block with nothing left to do, opened with Enter to uncheck its quests.
  const [reviewId, setReviewId] = useState<string>();
  const focus = useFocus(setNotice);
  const focusId = focus.focus !== 'loading' ? focus.focus?.id : undefined;
  useEffect(() => {
    setFocusSelected(0);
  }, [focusId]);

  const now = new Date();
  // D mode's block: the one whose window is on now, while it has quests left.
  const blockNow =
    routine.blocks.find((candidate) => candidate.id === reviewId) ??
    (routineHidden
      ? undefined
      : routine.blocks.find((candidate) => isBlockActiveNow(candidate.scheduledStart, now) && questsOf(candidate, questsById).some(isOpen)));
  // The block on screen in a session or variant choice.
  const phaseBlock = phase.kind === 'home' ? undefined : routine.blocks.find((candidate) => candidate.id === phase.blockId);

  const setQuest = (quest: Quest) => routine.setStatuses(new Map([[quest.id, quest]]));
  const toggleQuest = (id: string) => {
    const quest = questsById.get(id);
    if (quest !== undefined) setQuest(toggleDone(quest, new Date()));
  };

  const startSession = (blockId: string) => {
    const block = routine.blocks.find((candidate) => candidate.id === blockId);
    if (block === undefined) return;
    const openQuestIds = queueFromVariant(getActiveVariant(block).questIds, questsById);
    // Nothing left to do: Enter opens the block as it is, to uncheck what was done.
    if (openQuestIds.length === 0) {
      setReviewId(block.id);
      setBlockSelected(0);
      return;
    }
    const activeQuests = selectQuestsForBlock(openQuestIds, questsById, minutesLate(block.scheduledStart, new Date()));
    if (activeQuests.length === 0) return;
    const session = createQuestSession(
      activeQuests.map((quest) => quest.id),
      questsById
    );
    setPhase({ kind: 'in-session', blockId: block.id, session, total: activeQuests.length });
  };

  const nextVariant = (blockId: string) => {
    const block = routine.blocks.find((candidate) => candidate.id === blockId);
    const next = block && nextVariantId(block);
    if (block && next) routine.setVariant(block.id, next);
  };

  const projects = useProjects(isInsideExtension());
  const loadedConfig = config !== 'loading' && config ? config : undefined;

  // Creating and scheduling: the sheets (creator, day strip, relative dial, variant) over the page.
  const reloadToday = useRef(() => {});
  const planner = usePlanner({
    today,
    blocks: routine.blocks,
    projects: projects.projects === 'loading' ? undefined : projects.projects,
    reloadProjects: projects.reload,
    setVariant: routine.setVariant,
    postponeBlock: routine.postpone,
    onChanged: () => reloadToday.current(),
    onNotice: setNotice,
  });

  const hoje = useToday({
    enabled: on.has('hoje'),
    today,
    projects: projects.projects,
    setProjects: projects.setProjects,
    reloadProjects: projects.reload,
    firstDay: loadedConfig?.firstDay ?? localeFirstDay(navigator.language),
    weekGrid: loadedConfig?.weekGrid ?? false,
    resolveCard: (cardId) => {
      const item = missions.byId.get(cardId);
      const mission = item && (item.kind === 'task' ? projects.byId.get(projectId(cardId)) : projects.byGroup.get(item.title));
      return mission && { id: mission.id, title: item.title };
    },
    onPlaced: (cardId) => missions.placed(cardId),
    detailsFor: projects.detailsForMission,
    blocks: routine.blocks,
    questsById,
    routineMissing: routine.missing,
    onStartBlock: startSession,
    onNextVariant: nextVariant,
    onVariant: planner.pickVariant,
    onPostponeBlock: planner.postponeBlock,
    onSchedule: planner.schedule,
    onOpenMission: focus.start,
    onNotice: setNotice,
  });
  reloadToday.current = hoje.reload;
  const missions = useMissions({
    enabled: on.has('missoes'),
    today,
    turn,
    onOpen: (item) => focus.start(item.id, item.title),
    onPlace: (item) => hoje.place(item.id),
    placing: hoje.placing,
    onCreate: () => planner.openCreator(),
    detailsFor: projects.detailsForCard,
    onNotice: setNotice,
  });
  const videos = useVideos({ enabled: on.has('youtube'), today, turn, onNotice: setNotice });
  const daily = useDaily({ enabled: on.has('dodia'), rotation: loadedConfig?.dailyRotation ?? 1, sourcesKey: JSON.stringify(loadedConfig?.daily.map((entry) => [entry.id, entry.state]) ?? []) });

  const favorites = useFavorites();
  const loaded = loadedConfig;
  const weather = useWeather(config === 'loading' ? 'loading' : (config?.city ?? null));
  const top = useTop({
    favorites,
    limit: loaded?.favoritesOnTop ?? FAVORITES_MIN,
    weather,
    onCity: () => loaded && setConfigOpen('city'),
  });

  // Projetos (P), Notas e recursos (O) and the palette (/), over the page.
  const overlays = useOverlays({
    today,
    // A focus that starts in Projetos goes back there when it ends, on the same task.
    onOpenMission: (id, title) =>
      focus.start(id, title, { kind: 'projects', mission: id.startsWith('t-') ? id.slice(2) : (projects.byGroup.get(title)?.id ?? null) }),
    onOpenConfig: () => loaded && setConfigOpen('main'),
    onChanged: hoje.reload,
  });

  // The tab that replaced the one a focus ended in: back to Projetos, on the task the focus came from.
  useEffect(() => {
    if (!isInsideExtension()) return;
    void fetchFocusReturn().then(async (back) => {
      if (!back) return;
      void ackFocusReturn();
      const missions = (await fetchProjects())?.missions ?? [];
      const mission = missions.find((candidate) => candidate.id === back.origin.mission) ?? missions.find((candidate) => candidate.group === back.title);
      overlays.onOpenProjects(mission ? { mission: mission.id } : undefined);
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // The old config apps go to the bookmarks bar once (no URL twice); then the key leaves the config.
  const migrating = useRef(false);
  useEffect(() => {
    if (!loaded?.legacyApps.length || migrating.current) return;
    migrating.current = true;
    void favorites.migrate(loaded.legacyApps).then((done) => {
      if (done) void save({ ...loaded, legacyApps: [] });
    });
  }, [loaded, favorites, save]);

  // The block left Rotinas.md while a session was open: nothing to go on with.
  const lostBlock = phase.kind !== 'home' && phaseBlock === undefined;
  useEffect(() => {
    if (lostBlock) setPhase({ kind: 'home' });
  }, [lostBlock]);

  // Until the service says whether a focus is running, render nothing:
  // flashing the mosaic and then jumping to the timer would be worse.
  if (focus.focus === 'loading') return null;

  // All the data comes from the flow-brave service, which only answers the extension.
  if (!isInsideExtension()) {
    return <p className="app__outside">Abra pela nova aba do Brave, com a extensão do flow-brave carregada.</p>;
  }

  if (phase.kind === 'in-session' && phaseBlock) {
    const { session, total } = phase;
    const quest = currentQuest(session);
    if (quest !== undefined && !isSessionComplete(session)) {
      const applyAction = (action: Parameters<typeof applyQuestAction>[1]) => {
        const next = applyQuestAction(session, action, new Date());
        setQuest(next.questsById.get(quest.id)!);
        setPhase(isSessionComplete(next) ? { kind: 'home' } : { ...phase, session: next });
      };
      return (
        <QuestScreen
          quest={quest}
          position={total - session.queue.length + 1}
          total={total}
          motivationHint={neglectMotivation(quest, new Date())}
          onComplete={() => applyAction('done')}
          onSkip={() => applyAction('skipped')}
          onSnooze={() => applyAction('snoozed')}
        />
      );
    }
  }

  // --- D mode's center: a mission in focus outranks the routine ----------------

  let center: CenterModel | undefined;
  if (focus.focus !== undefined) {
    const current = focus.focus;
    const item = missions.byId.get(current.id);
    const quest = item
      ? asQuest(item)
      : asQuest({ id: current.id, title: current.title, lastTouchedAt: current.startedAt, postponeCount: 0, priority: PRIORITY_DEFAULT, notes: [] });
    // Judged from when it was last touched *before* this session (the item
    // as loaded), so a neglected group still shows its why.
    const motivationHint = item ? neglectMotivation(quest, new Date(current.startedAt)) : undefined;
    const postpone = () => focus.actions.askPostpone(item !== undefined && isHighPriority(item, missions.all));
    const focusNote = () => {
      setFocusSelected(3);
      noteRef.current?.focus();
    };
    const focusActions = [focus.actions.end, postpone, focus.actions.goToGroup, focusNote] as const;
    center = {
      kind: 'focus',
      count: focusActions.length,
      selected: focusSelected,
      select: setFocusSelected,
      render: (active) => (
        <FocusScreen
          quest={quest}
          startedAt={current.startedAt}
          noteRef={noteRef}
          selected={active ? focusSelected : -1}
          onSelect={setFocusSelected}
          onEnd={focus.actions.end}
          onPostpone={postpone}
          onGoToGroup={focus.actions.goToGroup}
          onAddNote={focus.actions.addNote}
          {...(motivationHint ? { motivationHint } : {})}
          {...(focus.notice || current.warnings ? { notice: focus.notice ?? current.warnings!.join(' ') } : {})}
        />
      ),
      command: (cmd) => {
        if (cmd === 'open') {
          focusActions[focusSelected]?.();
          return true;
        }
        const action = { back: focus.actions.end, postpone, group: focus.actions.goToGroup, 'card-notes': focusNote }[
          cmd as 'back' | 'postpone' | 'group' | 'card-notes'
        ];
        action?.();
        return action !== undefined;
      },
      legend: FOCUS_LEGEND,
    };
  } else if (blockNow) {
    const quests = questsOf(blockNow, questsById);
    const index = Math.min(blockSelected, quests.length - 1);
    center = {
      kind: 'block',
      count: quests.length,
      selected: index,
      select: setBlockSelected,
      render: (active) => (
        <Dashboard
          block={blockNow}
          questsById={questsById}
          onStart={() => startSession(blockNow.id)}
          onChangeVariant={() => nextVariant(blockNow.id)}
          onMarkWaiting={(id) => {
            const quest = questsById.get(id);
            if (quest) setQuest({ ...quest, status: 'waiting' });
          }}
          onUnblock={(id) => {
            const quest = questsById.get(id);
            if (quest) setQuest({ ...quest, status: 'pending' });
          }}
          onToggleDone={toggleQuest}
          selected={active ? index : -1}
        />
      ),
      command: (cmd) => {
        if (cmd === 'toggle' || cmd === 'complete') quests[index] && toggleQuest(quests[index].id);
        else if (cmd === 'open') startSession(blockNow.id);
        else if (cmd === 'variant' && blockNow.variants.length > 1) nextVariant(blockNow.id);
        else if (cmd === 'pick-variant' && blockNow.variants.length > 1) planner.pickVariant(blockNow.id);
        else if (cmd === 'back') {
          setRoutineHidden(true);
          setReviewId(undefined);
        }
        else if (cmd === 'postpone') planner.postponeBlock(blockNow.id);
        else return false;
        return true;
      },
      legend: blockNow.variants.length > 1 ? BLOCK_LEGEND : BLOCK_LEGEND.filter(([, label]) => !label.includes('variante')),
    };
  }

  const models: Record<string, SectionModel> = { hoje: hoje.model, missoes: missions.model, youtube: videos, dodia: daily };
  return (
    <>
      <Home
        sections={sections.map((section) => ({ model: models[section.id]!, width: models[section.id]!.width ?? section.width }))}
        center={center}
        top={top}
        paused={configOpen !== false || overlays.open || planner.open || focus.postponing !== undefined}
        onOpenConfig={() => loaded && setConfigOpen('main')}
        onCreateMission={() => planner.openCreator(hoje.creatorText())}
        onOpenProjects={() => overlays.onOpenProjects()}
        onOpenNotes={() => overlays.onOpenNotes()}
        onOpenPalette={overlays.onOpenPalette}
        onCalendar={hoje.showView}
        notice={notice ?? routine.notice}
      />
      {planner.element}
      {focus.postponing && focus.focus !== undefined && (
        <FocusPostpone
          title={focus.focus.title}
          today={today}
          suggested={focus.postponing.reviewOn}
          onConfirm={focus.actions.confirmPostpone}
          onCancel={focus.actions.cancelPostpone}
        />
      )}
      {configOpen && loaded && <ConfigOverlay config={loaded} at={configOpen} onSave={save} onClose={() => setConfigOpen(false)} />}
      {overlays.element}
    </>
  );
}
