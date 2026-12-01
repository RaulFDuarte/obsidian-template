/**
 * Demo page for the time components, outside the extension's build:
 * `npm run dev`, then open /demo/tempo.html.
 *
 * Query string (for screenshots): `today=2026-12-01`, `now=10:20`,
 * `active=strip|rel|abs|parser`, `keys=ArrowDown,ArrowRight,...` (replayed on load;
 * `Shift+ArrowRight` for a shifted key), `text=...` for the parser line.
 */

import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/space-grotesk/latin-500.css';
import '@fontsource/space-grotesk/latin-700.css';
import '@fontsource/ibm-plex-mono/latin-500.css';
import '../../index.css';
import './Demo.css';
import { DayStrip } from './DayStrip.tsx';
import { Dial } from './Dial.tsx';
import { addDays, fromMinutes, type IsoDate } from './datas.ts';
import type { DayItem } from './dayStrip.ts';
import type { DialBlock, DialLegend } from './dial.ts';
import { parseMission, segments } from './parser.ts';
import type { AreaOption } from './areas.ts';

const params = new URLSearchParams(location.search);
const localToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const today: IsoDate = params.get('today') ?? localToday();
const now = params.get('now') ?? fromMinutes(new Date().getHours() * 60 + new Date().getMinutes());

const ROUTINE: DayItem[] = [
  { id: 'manha', label: 'Manhã', kind: 'routine', time: '07:00', end: '09:00' },
  { id: 'almoco', label: 'Almoço', kind: 'routine', time: '12:00', end: '13:00' },
  { id: 'noite', label: 'Noite', kind: 'routine', time: '21:00', end: '22:30' },
];
const EXTRA: Record<number, DayItem[]> = {
  1: [{ id: 'ufabc', label: 'Lista de cálculo', kind: 'mission', time: '15:00' }],
  3: [{ id: 'dentista', label: 'Dentista', kind: 'mission', time: '14:30' }, { id: 'ler', label: 'Ler artigo da Quanta', kind: 'task' }],
  9: [{ id: 'mercado', label: 'Mercado', kind: 'task' }],
};
const itemsFor = (date: IsoDate): DayItem[] => {
  const offset = Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000);
  const extra = EXTRA[offset] ?? [];
  const items = [...ROUTINE, ...extra];
  return items.sort((a, b) => (a.time ?? '99') .localeCompare(b.time ?? '99'));
};
const blocks: DialBlock[] = ROUTINE.map((item) => ({ start: item.time!, end: item.end, label: item.label, tone: 'routine' }));

const AREAS: AreaOption[] = [
  { id: 'saude', label: 'Saúde' },
  { id: 'ufabc', label: 'Graduação UFABC' },
  { id: 'casa', label: '🏠 Casa' },
  { id: 'ufabc/tcc', label: 'TCC', area: 'Graduação UFABC' },
];

type Panel = 'strip' | 'rel' | 'abs' | 'parser';

function Legend({ legend }: { legend: DialLegend }) {
  return (
    <p className="keys demo__legend">
      {legend.map(([keys, label]) => (
        <span key={label + keys.join()}>
          {keys.map((k) => <kbd key={k}>{k}</kbd>)} {label}
        </span>
      ))}
    </p>
  );
}

function Demo() {
  const [active, setActive] = useState<Panel>((params.get('active') as Panel) ?? 'strip');
  const [log, setLog] = useState('');
  const [legends, setLegends] = useState<Partial<Record<Panel, DialLegend>>>({});
  const [text, setText] = useState(params.get('text') ?? 'Dentista sexta 9h #saúde até 12/12 "reunião de sexta"');
  const [round, setRound] = useState(0);
  const legendFor = (panel: Panel) => (legend: DialLegend) => setLegends((all) => ({ ...all, [panel]: legend }));
  const done = (what: string) => (value: unknown) => {
    setLog(`${what}: ${JSON.stringify(value)}`);
    setRound((n) => n + 1);
  };

  useEffect(() => {
    const keys = params.get('keys');
    if (!keys) return;
    const timer = setTimeout(() => {
      for (const spec of keys.split(',')) {
        const shift = spec.startsWith('Shift+');
        const key = shift ? spec.slice(6) : spec;
        window.dispatchEvent(new KeyboardEvent('keydown', { key, shiftKey: shift, bubbles: true }));
      }
    }, 50);
    return () => clearTimeout(timer);
  }, []);

  const parsed = parseMission(text, { today, areas: AREAS });

  return (
    <main className="demo">
      <h1 className="section-label">COMPONENTES DE TEMPO · hoje {today}, agora {now}</h1>

      <section className={`demo__panel demo__panel--wide${active === 'strip' ? ' demo__panel--active' : ''}`} onMouseDown={() => setActive('strip')}>
        <h2 className="section-label">DAYSTRIP</h2>
        <DayStrip
          key={`strip-${round}`}
          value={{ date: addDays(today, 3) }}
          today={today}
          now={now}
          subject="Consulta oftalmo"
          itemsFor={itemsFor}
          active={active === 'strip'}
          onCommit={done('DayStrip')}
          onCancel={() => done('DayStrip')('cancelado')}
          onLegend={legendFor('strip')}
        />
        {active === 'strip' && legends.strip && <Legend legend={legends.strip} />}
      </section>

      <section className={`demo__panel${active === 'rel' ? ' demo__panel--active' : ''}`} onMouseDown={() => setActive('rel')}>
        <h2 className="section-label">DIAL · ADIAR</h2>
        <Dial key={`rel-${round}`} mode="relative" from="12:30" blocks={blocks} active={active === 'rel'} onCommit={done('Adiar')} onCancel={() => done('Adiar')('cancelado')} onLegend={legendFor('rel')} />
        {active === 'rel' && legends.rel && <Legend legend={legends.rel} />}
      </section>

      <section className={`demo__panel${active === 'abs' ? ' demo__panel--active' : ''}`} onMouseDown={() => setActive('abs')}>
        <h2 className="section-label">DIAL · HORA</h2>
        <Dial key={`abs-${round}`} mode="absolute" time="08:40" blocks={blocks} active={active === 'abs'} onCommit={done('Hora')} onCancel={() => done('Hora')('cancelado')} onLegend={legendFor('abs')} />
        {active === 'abs' && legends.abs && <Legend legend={legends.abs} />}
      </section>

      <section className={`demo__panel demo__panel--parser${active === 'parser' ? ' demo__panel--active' : ''}`} onMouseDown={() => setActive('parser')}>
        <h2 className="section-label">PARSER</h2>
        <div className="demo__line">
          <div className="demo__mirror" aria-hidden="true">
            {segments(text, parsed.tokens).map((piece, i) => (
              <span key={i} className={piece.token ? `demo__tok demo__tok--${piece.token.kind}${piece.token.kind === 'area' && !piece.token.match ? ' demo__tok--unknown' : ''}` : undefined}>
                {piece.text}
              </span>
            ))}
          </div>
          <input value={text} onChange={(event) => setText(event.target.value)} spellCheck={false} />
        </div>
        <div className="demo__chips">
          <span className="demo__chip demo__chip--title">{parsed.title || 'sem título'}</span>
          {parsed.scheduled && <span className="demo__chip demo__chip--gold">⏳ {parsed.scheduled}</span>}
          {parsed.time && <span className="demo__chip demo__chip--gold">{parsed.time}</span>}
          {parsed.deadline && <span className="demo__chip demo__chip--rose">📅 {parsed.deadline}</span>}
          {parsed.area && <span className="demo__chip demo__chip--teal">{parsed.area.option.area ? `${parsed.area.option.area} › ` : ''}{parsed.area.option.label}</span>}
        </div>
      </section>

      <p className="demo__log">{log || 'Enter grava, Esc cancela. Clique num painel para dar o teclado a ele.'}</p>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Demo />
  </StrictMode>,
);
