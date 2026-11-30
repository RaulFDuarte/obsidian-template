import type { Block } from '../types.ts';
import './VariantPicker.css';

interface VariantPickerProps {
  block: Block;
  onSelect: (variantId: string) => void;
}

/**
 * Full-screen manual choice between a block's variants — e.g. "Almoço
 * completo" vs "Almoço curto" when a meeting is on the calendar. Manual
 * selection only: no context-based auto-switching.
 * Presentational only, same split as QuestScreen — no session/scheduling
 * logic lives here.
 */
export function VariantPicker({ block, onSelect }: VariantPickerProps) {
  return (
    <div className="variant-picker">
      <span className="variant-picker__label">{block.label.toUpperCase()}</span>
      <h1 className="variant-picker__title">Qual variante?</h1>

      <div className="variant-picker__options">
        {block.variants.map((variant) => (
          <button
            key={variant.id}
            type="button"
            className="variant-picker__button"
            onClick={() => onSelect(variant.id)}
          >
            {variant.label}
          </button>
        ))}
      </div>
    </div>
  );
}
