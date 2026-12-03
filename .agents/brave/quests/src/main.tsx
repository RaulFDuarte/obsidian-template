import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { PopupRoot } from './components/FocusPopup.tsx';
// Self-hosted fonts: the new tab opens dozens of times a day and must render
// instantly and offline, without a request to Google Fonts each time. Latin only:
// it covers pt-BR, and every subset would ship inside the extension.
import '@fontsource/space-grotesk/latin-500.css';
import '@fontsource/space-grotesk/latin-700.css';
import '@fontsource/ibm-plex-mono/latin-500.css';
import './theme/tokens.css';
import './index.css';
import { applyTheme, cachedTheme } from './theme/theme.ts';

// The last theme used, before the first paint: the config (and any change to it) arrives later.
applyTheme(cachedTheme());

const rootElement = document.getElementById('root');
if (rootElement === null) {
  throw new Error('Missing #root element in index.html');
}

const isPopup = new URLSearchParams(location.search).has('popup');
// An extension popup sizes itself to the content; the full-height layout of the new tab would collapse it.
if (isPopup) document.documentElement.classList.add('popup');

createRoot(rootElement).render(
  <StrictMode>
    {/* Same build, two entry points: the new tab, and the toolbar popup (?popup). */}
    {isPopup ? <PopupRoot /> : <App />}
  </StrictMode>
);
