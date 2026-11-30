import { useEffect, useState } from 'react';
import { QuestScreen } from './components/QuestScreen.tsx';
import { VariantPicker } from './components/VariantPicker.tsx';
import { Dashboard } from './components/Dashboard.tsx';
import { Home } from './components/Home.tsx';
import { FocusScreen } from './components/FocusScreen.tsx';
import type { BacklogCard, BacklogView } from './components/Backlog.tsx';
import type { WatchLaterView } from './components/WatchLaterColumn.tsx';
import { createQuestSession, currentQuest, applyQuestAction, isSessionComplete, queueFromVariant, toggleDone } from './questSession.ts';
import { getActiveVariant } from './blockVariant.ts';
import { selectQuestsForBlock, minutesLate, neglectMotivation, isBlockActiveNow } from './rulesEngine.ts';
import { asQuest, parkedLabel, priorityRanks, PRIORITY_DEFAULT, type BacklogItem } from './backlog.ts';
import { isInsideExtension } from './flowBrave.ts';
import { activeSections, useConfig, useHome } from './useHome.ts';
import { useRoutine } from './useRoutine.ts';
import type { Block, Quest } from './types.ts';

/** Shown where the routine would be when Prática/Rotinas.md doesn't exist yet. */
const ROUTINE_HINT = 'Crie Prática/Rotinas.md no vault para ver sua rotina aqui (formato em .agents/brave/README.md).';

type AppPhase =
  | { kind: 'home' }
  | { kind: 'picking-variant'; blockId: string }
  | { kind: 'in-session'; blockId: string; session: ReturnType<typeof createQuestSession>; total: number };

export function App() {
  const config = useConfig();
  const sections = activeSections(config);
  const routine = useRoutine(sections.has('rotina'));
  const { questsById } = routine;
  const [phase, setPhase] = useState<AppPhase>({ kind: 'home' });
  // The block on screen: the one a session or variant choice is about, else
  // the one that's on now. Shown for its whole window even once every quest
  // is done, so a check can still be undone.
  const now = new Date();
  const block: Block | undefined =
    phase.kind === 'home'
      ? routine.blocks.find((candidate) => isBlockActiveNow(candidate.scheduledStart, now))
      : routine.blocks.find((candidate) => candidate.id === phase.blockId);
  // The block's quests as the home screen lists them (waiting ones apart, as in Dashboard).
  const blockQuests = block
    ? getActiveVariant(block)
        .questIds.map((id) => questsById.get(id))
        .filter((quest): quest is Quest => quest !== undefined && quest.status !== 'waiting')
    : [];
  const showBlock = block !== undefined && blockQuests.length > 0;
  const setQuest = (quest: Quest) => routine.setStatuses(new Map([[quest.id, quest]]));
  const toggleQuest = (id: string) => {
    const quest = questsById.get(id);
    if (quest !== undefined) setQuest(toggleDone(quest, new Date()));
  };
  const remaining = blockQuests.filter((quest) => quest.status === 'pending' || quest.status === 'snoozed').length;

  const { focus, focusItem, focusNotice, focusActions, home } = useHome(
    sections,
    config !== 'loading',
    showBlock
      ? {
          count: blockQuests.length,
          toggle: (index) => toggleQuest(blockQuests[index]!.id),
          start: () => remaining > 0 && startSession(),
        }
      : undefined
  );

  const startSession = () => {
    if (block === undefined) return;
    const openQuestIds = queueFromVariant(getActiveVariant(block).questIds, questsById);
    const lateMinutes = minutesLate(block.scheduledStart, new Date());
    const activeQuests = selectQuestsForBlock(openQuestIds, questsById, lateMinutes);
    const session = createQuestSession(
      activeQuests.map((quest) => quest.id),
      questsById
    );
    setPhase({ kind: 'in-session', blockId: block.id, session, total: activeQuests.length });
  };

  // The block left Rotinas.md while a session or variant choice was open: nothing to go on with.
  const lostBlock = phase.kind !== 'home' && block === undefined;
  useEffect(() => {
    if (lostBlock) setPhase({ kind: 'home' });
  }, [lostBlock]);

  const withStatus = (id: string, status: Quest['status']) => {
    const quest = questsById.get(id);
    if (quest !== undefined) setQuest({ ...quest, status });
  };
  const dashboard = block && (
    <Dashboard
      block={block}
      questsById={questsById}
      onStart={startSession}
      onChangeVariant={() => setPhase({ kind: 'picking-variant', blockId: block.id })}
      onMarkWaiting={(id) => withStatus(id, 'waiting')}
      onUnblock={(id) => withStatus(id, 'pending')}
      onToggleDone={toggleQuest}
      selected={home.blockSelected}
      compact
    />
  );

  // Until the service says whether a focus is running, render nothing:
  // flashing the home and then jumping to the timer would be worse.
  if (focus === 'loading') {
    return null;
  }

  // A focus session outranks everything: any new tab opened while working on
  // a backlog item lands back on its timer.
  if (focus !== undefined) {
    const quest = focusItem ? asQuest(focusItem) : asQuest({ id: focus.id, title: focus.title, lastTouchedAt: focus.startedAt, postponeCount: 0, priority: PRIORITY_DEFAULT, notes: [] });
    // Judged from when it was last touched *before* this session (the item
    // as loaded), so a neglected group still shows its why.
    const motivationHint = focusItem ? neglectMotivation(quest, new Date(focus.startedAt)) : undefined;
    return (
      <FocusScreen
        quest={quest}
        startedAt={focus.startedAt}
        {...(motivationHint ? { motivationHint } : {})}
        {...(focusNotice ? { notice: focusNotice } : {})}
        {...focusActions}
      />
    );
  }

  if (phase.kind === 'home') {
    // All the data comes from the flow-brave service, which only answers the extension.
    if (!isInsideExtension()) {
      return <p className="app__outside">Abra pela nova aba do Brave, com a extensão do flow-brave carregada.</p>;
    }
    const ranks = priorityRanks(home.all);
    const toCard = (item: BacklogItem): BacklogCard => {
      const motivationHint = neglectMotivation(asQuest(item), now);
      const delta = home.confirmed?.get(item.id);
      // "#n de N" only once the item was ever compared: an unranked backlog
      // is all ties, and "#1 de 43" on every card would say nothing.
      const ranked = item.priority !== PRIORITY_DEFAULT || delta !== undefined;
      return {
        id: item.id,
        title: item.title,
        parked: parkedLabel(item.lastTouchedAt, now),
        notes: item.notes,
        ...(item.category ? { category: item.category } : {}),
        ...(motivationHint ? { motivationHint } : {}),
        ...(ranked ? { rank: ranks.get(item.id)! } : {}),
        ...(delta !== undefined ? { delta } : {}),
      };
    };
    const backlogView: BacklogView | undefined =
      home.items === 'off'
        ? undefined
        : home.items === 'ready'
        ? {
            kind: 'cards',
            box: home.box.map(toCard),
            cards: home.cards.map(toCard),
            total: home.all.length,
            confirmed: home.confirmed !== undefined,
          }
        : { kind: home.items };
    const videosView: WatchLaterView | undefined =
      home.videos === 'off'
        ? undefined
        : home.videos === 'loading'
        ? { kind: 'loading' }
        : Array.isArray(home.videos)
          ? { kind: 'videos', videos: home.videos, ...(home.videosWarning ? { warning: home.videosWarning } : {}) }
          : { kind: 'unavailable', reason: home.videos.error };
    return (
      <Home
        {...(showBlock ? { block: dashboard } : {})}
        column={home.column}
        backlog={backlogView}
        backlogSelected={home.backlogSelected}
        backlogMode={home.inBox ? 'in-box' : home.box.length > 0 ? 'box-open' : 'plain'}
        notesOpen={home.notesOpen}
        videos={videosView}
        videoSelected={home.videoSelected}
        {...(home.notice || routine.notice || (sections.has('rotina') && routine.missing)
          ? { notice: home.notice ?? routine.notice ?? ROUTINE_HINT }
          : {})}
        onCommand={home.command}
        onSelect={home.select}
        onOpenItem={home.open}
        onPostpone={home.postpone}
        onBoxAdd={home.boxAdd}
        onBoxMove={home.boxMove}
        onBoxRemove={home.boxRemove}
        onConfirmBox={home.confirmBox}
        onOpenVideo={home.openVideo}
        onRemoveVideo={home.remove}
        onRefreshVideos={home.refresh}
      />
    );
  }

  if (block === undefined) {
    return null; // the effect above goes back home
  }

  if (phase.kind === 'picking-variant') {
    return (
      <VariantPicker
        block={block}
        onSelect={(variantId) => {
          routine.setVariant(block.id, variantId);
          setPhase({ kind: 'home' });
        }}
      />
    );
  }

  const { session, total } = phase;
  const quest = currentQuest(session);

  if (quest === undefined || isSessionComplete(session)) {
    // Shouldn't happen — startSession only ever begins with a non-empty
    // queue — but fall back to the dashboard defensively rather than
    // render a blank screen.
    return dashboard ?? null;
  }

  const position = total - session.queue.length + 1;
  const motivationHint = neglectMotivation(quest, new Date());

  const applyAction = (action: Parameters<typeof applyQuestAction>[1]) => {
    const next = applyQuestAction(session, action, new Date());
    setQuest(next.questsById.get(quest.id)!);
    setPhase(isSessionComplete(next) ? { kind: 'home' } : { kind: 'in-session', blockId: phase.blockId, session: next, total });
  };

  return (
    <QuestScreen
      quest={quest}
      position={position}
      total={total}
      motivationHint={motivationHint}
      onComplete={() => applyAction('done')}
      onSkip={() => applyAction('skipped')}
      onSnooze={() => applyAction('snoozed')}
    />
  );
}

