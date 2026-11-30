import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getActiveVariant, withActiveVariant } from '../src/blockVariant.ts';
import type { Block } from '../src/types.ts';

function makeBlock(): Block {
  return {
    id: 'lunch',
    label: 'Almoço',
    scheduledStart: '12:00',
    activeVariantId: 'full',
    variants: [
      { id: 'full', label: 'Almoço completo', questIds: ['q1', 'q2'] },
      { id: 'short', label: 'Almoço curto', questIds: ['q1'] },
    ],
  };
}

test('getActiveVariant', async (t) => {
  await t.test('returns the variant matching activeVariantId', () => {
    const block = makeBlock();
    assert.equal(getActiveVariant(block).id, 'full');
  });

  await t.test('falls back to the first variant when activeVariantId is stale', () => {
    const block = { ...makeBlock(), activeVariantId: 'nonexistent' };
    assert.equal(getActiveVariant(block).id, 'full');
  });
});

test('withActiveVariant', async (t) => {
  await t.test('switches the active variant', () => {
    const block = makeBlock();
    const updated = withActiveVariant(block, 'short');
    assert.equal(updated.activeVariantId, 'short');
  });

  await t.test('is a no-op when the variant id is already active', () => {
    const block = makeBlock();
    const updated = withActiveVariant(block, 'full');
    assert.equal(updated, block);
  });

  await t.test('is a no-op when the variant id does not exist on the block', () => {
    const block = makeBlock();
    const updated = withActiveVariant(block, 'nonexistent');
    assert.equal(updated, block);
  });
});
