import { forwardRef, useState } from 'react';
import './NoteInput.css';

interface NoteInputProps {
  /** Resolves true when the note was saved; the field clears only then. */
  onSave: (text: string) => Promise<boolean>;
  autoFocus?: boolean;
  placeholder?: string;
  /** Esc on a typed draft clears it and goes no further: where Esc also ends something, it must not eat the text. */
  clearOnEscape?: boolean;
}

/** One-line note field: Enter saves, nothing else to learn. Says "salva"
 * briefly after a save so the user knows it landed in the Obsidian note. */
export const NoteInput = forwardRef<HTMLInputElement, NoteInputProps>(function NoteInput({ onSave, autoFocus, placeholder, clearOnEscape }, ref) {
  const [text, setText] = useState('');
  const [status, setStatus] = useState<string>();

  return (
    <form
      className="note-input"
      onSubmit={(event) => {
        event.preventDefault();
        const value = text.trim();
        if (!value) return;
        setStatus('salvando…');
        void onSave(value).then((ok) => {
          setStatus(ok ? 'nota salva' : 'não consegui salvar');
          if (ok) setText('');
        });
      }}
    >
      <input
        ref={ref}
        className="note-input__field"
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setStatus(undefined);
        }}
        placeholder={placeholder ?? 'Anotar algo sobre este grupo…'}
        aria-label="Nota"
        autoFocus={autoFocus}
        onKeyDown={(event) => {
          if (clearOnEscape && event.key === 'Escape' && text) {
            event.stopPropagation();
            setText('');
            setStatus(undefined);
          }
        }}
        maxLength={500}
      />
      <span className="note-input__status" aria-live="polite">
        {status}
      </span>
    </form>
  );
});
