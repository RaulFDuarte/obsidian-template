import { useState } from 'react';
import type { Block } from '../types.ts';
import { reduceVariantChoice } from '../blockVariant.ts';
import { useKeyCapture } from './tempo/teclas.ts';
import { Sheet } from './Sheet.tsx';
import type { Legend } from '../sections.ts';
import './VariantPicker.css';

interface VariantPickerProps {
  block: Block;
  onSelect: (variantId: string) => void;
  onCancel: () => void;
}

const LEGEND: Legend = [
  [['↑', '↓'], 'escolher'],
  [['1-9'], 'direto'],
  [['Enter'], 'trocar'],
  [['Esc'], 'cancelar'],
];

/**
 * "Qual variante?": the manual choice between a block's variants (e.g. the
 * full lunch or the short one when a meeting is on), by keyboard (↑/↓, 1-9,
 * Enter, Esc) or mouse, over the blurred page. The choice holds for the day
 * (the service keeps it). Presentational: the choice goes to `onSelect`.
 */
export function VariantPicker({ block, onSelect, onCancel }: VariantPickerProps) {
  const [index, setIndex] = useState(() => Math.max(0, block.variants.findIndex((variant) => variant.id === block.activeVariantId)));

  useKeyCapture(true, ({ key }) => {
    const result = reduceVariantChoice(index, key, block.variants.length);
    setIndex(result.index);
    if (result.done === 'pick') onSelect(block.variants[result.index]!.id);
    else if (result.done === 'cancel') onCancel();
    return result.handled;
  });

  return (
    <Sheet label={block.label.toUpperCase()} title="Qual variante?" legend={LEGEND} onDismiss={onCancel} className="variant-picker">
      <ol className="variant-picker__options">
        {block.variants.map((variant, at) => (
          <li key={variant.id}>
            <button
              type="button"
              tabIndex={-1}
              className={`variant-picker__option${at === index ? ' variant-picker__option--selected' : ''}`}
              onMouseEnter={() => setIndex(at)}
              onClick={() => onSelect(variant.id)}
            >
              <kbd className="variant-picker__key">{at + 1}</kbd>
              <span className="variant-picker__name">{variant.label}</span>
              <span className="variant-picker__count">
                {variant.questIds.length} {variant.questIds.length === 1 ? 'tarefa' : 'tarefas'}
              </span>
              {variant.id === block.activeVariantId && <span className="variant-picker__now">agora</span>}
            </button>
          </li>
        ))}
      </ol>
    </Sheet>
  );
}
