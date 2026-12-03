/**
 * Pure helpers for resolving a Block's active variant.
 *
 * Split out from questSession.ts (Single Responsibility): this is about
 * *which* variant a block is running, session.ts is about driving the
 * quest queue *within* a chosen variant. Selection is manual (the variant
 * picker; the service keeps the choice for the day), no context-based
 * auto-switching (e.g. "shrink lunch when a meeting is on the calendar").
 */

import type { Block, BlockVariant } from './types.ts';

/** The variant currently active for a block. Falls back to the first
 * variant if `activeVariantId` doesn't match any (defensive against stale
 * ids after a variant is removed from a block's definition). */
export function getActiveVariant(block: Block): BlockVariant {
  return block.variants.find((variant) => variant.id === block.activeVariantId) ?? block.variants[0]!;
}

/** Returns a new Block with a different variant marked active. No-op
 * (returns the same reference) if `variantId` isn't one of the block's
 * variants, so callers can pass user input without validating first. */
export function withActiveVariant(block: Block, variantId: string): Block {
  if (block.activeVariantId === variantId) {
    return block;
  }
  if (!block.variants.some((variant) => variant.id === variantId)) {
    return block;
  }
  return { ...block, activeVariantId: variantId };
}

/** The variant after the active one, wrapping around (V on a block). Undefined when
 * there is no choice (a single variant). */
export function nextVariantId(block: Block): string | undefined {
  if (block.variants.length < 2) return undefined;
  const at = block.variants.indexOf(getActiveVariant(block));
  return block.variants[(at + 1) % block.variants.length]!.id;
}

/**
 * "Qual variante?" by keyboard: ↑/↓ move (wrapping), 1-9 pick that one at
 * once, Enter picks the highlighted one, Esc cancels. `count` variants.
 */
export function reduceVariantChoice(
  index: number,
  key: string,
  count: number
): { index: number; handled: boolean; done?: 'pick' | 'cancel' } {
  if (key === 'ArrowDown' || key === 'ArrowUp') {
    const step = key === 'ArrowDown' ? 1 : -1;
    return { index: (index + step + count) % count, handled: true };
  }
  if (/^[1-9]$/.test(key)) {
    const at = Number(key) - 1;
    return at < count ? { index: at, handled: true, done: 'pick' } : { index, handled: true };
  }
  if (key === 'Enter') return { index, handled: true, done: 'pick' };
  if (key === 'Escape') return { index, handled: true, done: 'cancel' };
  return { index, handled: false };
}
