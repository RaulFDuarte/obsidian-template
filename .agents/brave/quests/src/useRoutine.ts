/**
 * The daily routine as the new tab sees it: blocks and quests read from
 * Prática/Rotinas.md through the flow-brave service, with every change
 * applied here at once and written back to the note (the checkbox) in the
 * background. A new day starts over on the service side: it saves the
 * previous day to the routine history and clears the checkboxes.
 */

import { useCallback, useEffect, useState } from 'react';
import { fetchRoutine, postponeBlock, setBlockVariant, setQuestStatus, type Routine } from './flowBrave.ts';
import { withActiveVariant } from './blockVariant.ts';
import type { Quest, QuestStatus } from './types.ts';

export function useRoutine(enabled: boolean) {
  const [routine, setRoutine] = useState<Routine | undefined | 'loading'>('loading');
  const [notice, setNotice] = useState<string>();

  useEffect(() => {
    if (enabled) void fetchRoutine().then(setRoutine);
  }, [enabled]);

  const loaded = typeof routine === 'object' ? routine : undefined;

  /** New statuses for some quests (a session step, a check from the home screen). */
  const setStatuses = useCallback(
    (changes: ReadonlyMap<string, Quest>) => {
      if (loaded === undefined || changes.size === 0) return;
      const questsById = new Map(loaded.questsById);
      const written: [string, QuestStatus][] = [];
      for (const [id, quest] of changes) {
        if (questsById.get(id)?.status !== quest.status) written.push([id, quest.status]);
        questsById.set(id, quest);
      }
      setRoutine({ ...loaded, questsById });
      for (const [id, status] of written) {
        void setQuestStatus(id, status).then((result) => {
          if (!result.ok) setNotice(`Não consegui marcar na rotina: ${result.warnings.join(' ')}`);
        });
      }
    },
    [loaded]
  );

  const setVariant = useCallback(
    (blockId: string, variantId: string) => {
      if (loaded === undefined) return;
      setRoutine({ ...loaded, blocks: loaded.blocks.map((block) => (block.id === blockId ? withActiveVariant(block, variantId) : block)) });
      void setBlockVariant(blockId, variantId).then((result) => {
        if (!result.ok) setNotice(`Não consegui trocar a variante: ${result.warnings.join(' ')}`);
      });
    },
    [loaded]
  );

  /** A block starts later today only (the service forgets it at the turn of the day). */
  const postpone = useCallback(
    (blockId: string, time: string) => {
      if (loaded === undefined) return;
      setRoutine({
        ...loaded,
        blocks: loaded.blocks.map((block) => {
          if (block.id !== blockId) return block;
          const original = block.originalStart ?? block.scheduledStart;
          const { originalStart: _original, ...rest } = block;
          return time === original ? rest : { ...rest, scheduledStart: time, originalStart: original };
        }),
      });
      void postponeBlock(blockId, time).then((result) => {
        if (!result.ok) setNotice(`Não consegui adiar o bloco: ${result.warnings.join(' ')}`);
      });
    },
    [loaded]
  );

  return {
    blocks: loaded?.blocks ?? [],
    questsById: loaded?.questsById ?? new Map<string, Quest>(),
    /** Rotinas.md is missing: the page shows how to start one. */
    missing: loaded !== undefined && !loaded.exists,
    notice,
    setStatuses,
    setVariant,
    postpone,
  } as const;
}
