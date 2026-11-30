import { useEffect, useState } from 'react';
import { isInsideExtension, type Config } from '../flowBrave.ts';
import './TopBar.css';

/** "seg, 30 nov" */
export function shortDate(date: Date): string {
  const weekday = date.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
  const month = date.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '');
  return `${weekday}, ${date.getDate()} ${month}`;
}

/** The site's icon as the browser has it cached (the extension's `favicon` permission). */
const faviconUrl = (url: string) =>
  isInsideExtension() ? `${location.origin}/_favicon/?pageUrl=${encodeURIComponent(url)}&size=64` : undefined;

function AppIcon({ name, url }: { name: string; url: string }) {
  const [failed, setFailed] = useState(false);
  const src = faviconUrl(url);
  return src && !failed ? (
    <img className="top-bar__icon" src={src} alt="" onError={() => setFailed(true)} />
  ) : (
    <span className="top-bar__icon top-bar__icon--letter">{name.slice(0, 1).toUpperCase()}</span>
  );
}

interface TopBarProps {
  apps: Config['apps'];
}

/** Clock and date on the left, app shortcuts on the right (keys 1-9), on every mode of the page. */
export function TopBar({ apps }: TopBarProps) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    // Tick on the minute, not every second: the clock shows no seconds.
    let timer: number;
    const tick = () => {
      setNow(new Date());
      timer = window.setTimeout(tick, 60_000 - (Date.now() % 60_000) + 50);
    };
    timer = window.setTimeout(tick, 60_000 - (Date.now() % 60_000) + 50);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <header className="top-bar">
      <div className="top-bar__clock">
        <time className="top-bar__time" dateTime={now.toISOString()}>
          {now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
        </time>
        <span className="top-bar__date">{shortDate(now)}</span>
      </div>
      {apps.length > 0 && (
        <nav className="top-bar__apps" aria-label="Apps">
          {apps.map((app, index) => (
            <a key={`${app.url}|${index}`} className="top-bar__app" href={app.url} title={app.url}>
              <span className="top-bar__tile">
                <AppIcon name={app.name} url={app.url} />
                {index < 9 && <span className="top-bar__key">{index + 1}</span>}
              </span>
              <span className="top-bar__name">{app.name}</span>
            </a>
          ))}
        </nav>
      )}
    </header>
  );
}
