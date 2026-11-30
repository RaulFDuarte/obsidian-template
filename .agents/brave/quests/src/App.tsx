import { useEffect, useRef, useState } from 'react';
import { QuestScreen } from './components/QuestScreen.tsx';
import { VariantPicker } from './components/VariantPicker.tsx';
import { Dashboard } from './components/Dashboard.tsx';
import { Home } from './components/Home.tsx';
import { TopBar } from './components/TopBar.tsx';
import { ConfigOverlay } from './components/ConfigOverlay.tsx';
import { FocusScreen } from './components/FocusScreen.tsx';
import { createQuestSession, currentQuest, applyQuestAction, isSessionComplete, queueFromVariant, toggleDone } from './questSession.ts';
import { getActiveVariant } from './blockVariant.ts';
import { selectQuestsForBlock, minutesLate, neglectMotivation, isBlockActiveNow } from './rulesEngine.ts';
import { asQuest, isHighPriority, localDate, PRIORITY_DEFAULT } from './backlog.ts';
import { isInsideExtension } from './flowBrave.ts';
import { activeSections, useConfig } from './useConfig.ts';
import { useRoutine } from './useRoutine.ts';
import { useFocus } from './useFocus.ts';
import { useMissions } from './useMissions.tsx';
import { useToday } from './useToday.tsx';
import { useVideos } from './useVideos.tsx';
import { useDaily } from './useDaily.tsx';
import { takeBacklogTurn } from './storage.ts';
import type { CenterModel, Legend, SectionModel } from './sections.ts';
import type { Block, Quest } from './types.ts';

type AppPhase =
  | { kind: 'home' }
  | { kind: 'picking-variant'; blockId: string }
  | { kind: 'in-session'; blockId: string; session: ReturnType<typeof createQuestSession>; total: number };

const FOCUS_LEGEND: Legend = [
  [['E'], 'encerrar'],
  [['A'], 'adiar'],
  [['G'], 'ir para o grupo'],
  [['N'], 'nota'],
];

const BLOCK_LEGEND: Legend = [
  [['↑', '↓'], 'escolher'],
  [['C'], 'concluir'],
  [['Enter'], 'iniciar bloco'],
  [['V'], 'variante'],
];

/** A block's quests as the page lists them (waiting ones apart, as in Dashboard). */
const questsOf = (block: Block, questsById: ReadonlyMap<string, Quest>) =>
  getActiveVariant(block)
    .questIds.map((id) => questsById.get(id))
    .filter((quest): quest is Quest => quest !== undefined && quest.status !== 'waiting');
const isOpen = (quest: Quest) => quest.status === 'pending' || quest.status === 'snoozed';

export function App() {
  const { config, save } = useConfig();
  const sections = activeSections(config);
  const on = new Set(sections.map((section) => section.id));
  const [today] = useState(() => localDate(new Date()));
  const [turn] = useState(() => (isInsideExtension() ? takeBacklogTurn(today) : 0));
  const [notice, setNotice] = useState<string>();
  const [configOpen, setConfigOpen] = useState(false);
  const noteRef = useRef<HTMLInputElement>(null);

  const routine = useRoutine(on.has('hoje'));
  const { questsById } = routine;
  const [phase, setPhase] = useState<AppPhase>({ kind: 'home' });
  const [blockSelected, setBlockSelected] = useState(0);
  const focus = useFocus(setNotice);

  const now = new Date();
  // D mode's block: the one whose window is on now, while it has quests left.
  const blockNow = routine.blocks.find(
    (candidate) => isBlockActiveNow(candidate.scheduledStart, now) && questsOf(candidate, questsById).some(isOpen)
  );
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
    const activeQuests = selectQuestsForBlock(openQuestIds, questsById, minutesLate(block.scheduledStart, new Date()));
    if (activeQuests.length === 0) return;
    const session = createQuestSession(
      activeQuests.map((quest) => quest.id),
      questsById
    );
    setPhase({ kind: 'in-session', blockId: block.id, session, total: activeQuests.length });
  };

  const hoje = useToday({
    enabled: on.has('hoje'),
    blocks: routine.blocks,
    questsById,
    routineMissing: routine.missing,
    onStartBlock: startSession,
    onVariant: (blockId) => setPhase({ kind: 'picking-variant', blockId }),
    onOpenGroup: focus.start,
    onNotice: setNotice,
  });
  const missions = useMissions({
    enabled: on.has('missoes'),
    today,
    turn,
    onOpen: (item) => focus.start(item.id, item.title),
    onScheduled: hoje.reload,
    onNotice: setNotice,
  });
  const videos = useVideos({ enabled: on.has('youtube'), today, turn, onNotice: setNotice });
  const daily = useDaily(on.has('dodia'));

  // The block left Rotinas.md while a session or variant choice was open: nothing to go on with.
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

  if (phase.kind === 'picking-variant' && phaseBlock) {
    return (
      <VariantPicker
        block={phaseBlock}
        onSelect={(variantId) => {
          routine.setVariant(phaseBlock.id, variantId);
          setPhase({ kind: 'home' });
        }}
      />
    );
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
    const postpone = () => focus.actions.postpone(item !== undefined && isHighPriority(item, missions.all));
    center = {
      kind: 'focus',
      count: 0,
      selected: 0,
      select: () => {},
      render: () => (
        <FocusScreen
          quest={quest}
          startedAt={current.startedAt}
          noteRef={noteRef}
          onEnd={focus.actions.end}
          onPostpone={postpone}
          onGoToGroup={focus.actions.goToGroup}
          onAddNote={focus.actions.addNote}
          {...(motivationHint ? { motivationHint } : {})}
          {...(focus.notice ? { notice: focus.notice } : {})}
        />
      ),
      command: (cmd) => {
        const action = { end: focus.actions.end, postpone, group: focus.actions.goToGroup, notes: () => noteRef.current?.focus() }[
          cmd as 'end' | 'postpone' | 'group' | 'notes'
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
          onChangeVariant={() => setPhase({ kind: 'picking-variant', blockId: blockNow.id })}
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
        if (cmd === 'toggle') quests[index] && toggleQuest(quests[index].id);
        else if (cmd === 'open') startSession(blockNow.id);
        else if (cmd === 'variant') setPhase({ kind: 'picking-variant', blockId: blockNow.id });
        else return false;
        return true;
      },
      legend: BLOCK_LEGEND,
    };
  }

  const models: Record<string, SectionModel> = { hoje: hoje.model, missoes: missions.model, youtube: videos, dodia: daily };
  const apps = config !== 'loading' && config ? config.apps : [];

  return (
    <>
      <TopBar apps={apps} />
      <Home
        sections={sections.map((section) => ({ model: models[section.id]!, width: section.width }))}
        center={center}
        apps={apps}
        paused={configOpen}
        onOpenConfig={() => config !== 'loading' && config && setConfigOpen(true)}
        notice={notice ?? routine.notice}
      />
      {configOpen && config !== 'loading' && config && <ConfigOverlay config={config} onSave={save} onClose={() => setConfigOpen(false)} />}
    </>
  );
}
