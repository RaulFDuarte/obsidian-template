import { useEffect, useLayoutEffect, type MouseEvent } from 'react';
import { isInsideExtension } from '../flowBrave.ts';
import type { Address } from '../useAddress.ts';
import type { Suggestion } from '../address.ts';
import './AddressBar.css';

const favicon = (url: string) => (isInsideExtension() ? `${location.origin}/_favicon/?pageUrl=${encodeURIComponent(url)}&size=32` : undefined);

const BADGE: Partial<Record<Suggestion['kind'], string>> = { tab: 'Mudar para a aba', bookmark: 'Favorito', top: 'Mais visitado' };

function RowIcon({ row }: { row: Suggestion }) {
  if (row.kind === 'search') return <span className="address__icon address__icon--glyph" aria-hidden="true">⌕</span>;
  const src = favicon(row.url);
  return src ? <img className="address__icon" src={src} alt="" /> : <span className="address__icon address__icon--glyph" aria-hidden="true">·</span>;
}

/** The address bar of the top bar: a text field with the browser's suggestions under it. Keys: useAddress.ts. */
export function AddressBar({ address }: { address: Address }) {
  const { inputRef, value, typedLength, rows, selected, open, focused } = address;

  useEffect(() => address.autofocus(), [address.autofocus]);

  // The completed part stays selected, so the next key replaces it (like the omnibox).
  useLayoutEffect(() => {
    const input = inputRef.current;
    if (input && focused && value.length > typedLength && document.activeElement === input) input.setSelectionRange(typedLength, value.length);
  });

  // Rows keep the field focused: pressing one must not blur it before the click lands.
  const keepFocus = (event: MouseEvent) => event.preventDefault();

  return (
    <div className={`address${focused ? ' address--focused' : ''}`} role="search">
      <span className="address__lens" aria-hidden="true">⌕</span>
      <input
        ref={inputRef}
        className="address__input"
        type="text"
        value={value}
        placeholder="Pesquisar ou digitar um endereço"
        aria-label="Barra de endereço"
        aria-expanded={open}
        aria-controls="address-rows"
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        onFocus={() => address.setFocused(true)}
        onBlur={() => address.setFocused(false)}
        onChange={(event) => address.onChange(event.target.value, (event.nativeEvent as InputEvent).inputType?.startsWith('delete') ?? false)}
        onKeyDown={address.onKey}
      />
      {focused && !value && <span className="address__hint" aria-hidden="true">Ctrl+L</span>}
      {open && (
        <ul className="address__rows" id="address-rows" role="listbox">
          {rows.map((row, index) => (
            <li
              key={`${row.kind}-${row.url}-${row.text ?? ''}`}
              className={`address__row${index === selected ? ' address__row--selected' : ''}`}
              role="option"
              aria-selected={index === selected}
              onMouseDown={keepFocus}
              onMouseMove={() => index !== selected && address.choose(index)}
              onClick={(event) => address.go(row, event.ctrlKey || event.altKey)}
              onAuxClick={(event) => event.button === 1 && address.go(row, true)}
            >
              <RowIcon row={row} />
              <span className="address__title">{row.title}</span>
              {row.kind !== 'search' && row.kind !== 'url' && row.title !== row.url && <span className="address__url">{row.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}</span>}
              {BADGE[row.kind] && <span className="address__badge">{BADGE[row.kind]}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
