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
