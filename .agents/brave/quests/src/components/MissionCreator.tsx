/**
 * The mission creator (Q, or Enter on the TAREFAS heading): one line read by
 * the pt-BR parser as it is typed (recognized pieces highlighted), and chips
 * below with what it understood. Tab goes into the chips, which become fields:
 * the day opens the DayStrip (with its order and time levels), the time the
 * absolute Dial, the area a search over areas and epics, and Space on the day
 * swaps ⏳ Agendar / 📅 Prazo. A chip writes its choice into the line (amanhã,
 * 21/12, 14:30, até 21/12, #área; changing the chip replaces that piece, see
 * tempo/texto.ts), so the line stays the source of truth and teaches the syntax;
 * only what the line cannot hold (a piece inside quotes, the place in the day)
 * is kept as an override, and then it wins over the text.
 * Enter creates from anywhere, Esc goes back to the line, then closes.
 *
 * The rules (what the line and chips make) are in planner.ts; this file draws
 * them and routes the keys. One window listener, registered once on mount and
 * in the capture phase, runs before the fields' own (the DayStrip registers
 * when it mounts, later), so Tab, Enter and Esc always mean the same here.
 */

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { DayStrip } from './tempo/DayStrip.tsx';
import { DialFace } from './tempo/Dial.tsx';
import { defaultSlot, reduceDayStrip, suggestTime, type DayStripState } from './tempo/dayStrip.ts';
import { dialLegend, dialTime, initDial, reduceDial, type DialBlock, type DialState } from './tempo/dial.ts';
import { searchAreas, type AreaOption } from './tempo/areas.ts';
import { segments } from './tempo/parser.ts';
import { WEEKDAYS_SHORT, daysBetween, splitDate, weekday, type Hhmm, type IsoDate } from './tempo/datas.ts';
import { keyInput } from './tempo/teclas.ts';
import { toggleDateKind, writePiece, type PieceKind, type PieceValue } from './tempo/texto.ts';
import { Sheet } from './Sheet.tsx';
import {
  areaLabel, areaOptions, creatorDraft, creatorMission, dayItems, toggleKind, type CreatorOverrides,
} from '../planner.ts';
import type { NewMission, Projects } from '../flowBrave.ts';
import type { DayStripResult } from './tempo/dayStrip.ts';
import type { Legend } from '../sections.ts';
import type { Block } from '../types.ts';
import './MissionCreator.css';

export interface MissionCreatorProps {
  today: IsoDate;
  /** The clock ("HH:mm"), for suggesting a time today. */
  now: Hhmm;
  /** Areas, epics and the scheduled missions (the day's list); undefined while loading. */
  projects: Projects | undefined;
  blocks: readonly Block[];
  /** Creates it; `position` is where it goes in its ⏳ day. Resolves true when it was written. */
  onCreate: (mission: NewMission, position?: DayStripResult['position']) => Promise<boolean>;
  onClose: () => void;
  /** The line starts with this text, the cursor at its end ("21/12 " when Q is pressed with that day selected). */
  textoInicial?: string;
}

type Focus = 'line' | 'date' | 'time' | 'area';
const CHIPS: Focus[] = ['date', 'time', 'area'];
const ORDER: Focus[] = ['line', ...CHIPS];

/** "hoje", "amanhã", "sex 04/12". */
function chipDate(date: IsoDate, today: IsoDate): string {
  const diff = daysBetween(today, date);
  if (diff === 0) return 'hoje';
  if (diff === 1) return 'amanhã';
  const [, month, day] = splitDate(date);
  return `${WEEKDAYS_SHORT[weekday(date)]} ${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}`;
}

const AREA_RESULTS = 6;

export function MissionCreator({ today, now, projects, blocks, onCreate, onClose, textoInicial = '' }: MissionCreatorProps) {
  const [text, setTextState] = useState(textoInicial);
  // The latest text, for chip callbacks that run before the next render.
  const textRef = useRef(textoInicial);
  const setText = (next: string) => {
    textRef.current = next;
    setTextState(next);
  };
  const [overrides, setOverrides] = useState<CreatorOverrides>({});
  const [focus, setFocus] = useState<Focus>('line');
  const [dial, setDial] = useState<DialState>();
  const [stripLegend, setStripLegend] = useState<Legend>([]);
  const [stripLevel, setStripLevel] = useState(0);
  const [areaQuery, setAreaQuery] = useState('');
  const [areaIndex, setAreaIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const line = useRef<HTMLInputElement>(null);
  const mirror = useRef<HTMLDivElement>(null);
  const areaInput = useRef<HTMLInputElement>(null);
  const cursorPlaced = useRef(false);

  const options = useMemo(() => (projects ? areaOptions(projects) : []), [projects]);
  const overridesRef = useRef(overrides);
  overridesRef.current = overrides;
  const draft = creatorDraft(text, overrides, { today, areas: options });
  const date = draft.date;
  const itemsFor = (day: IsoDate) => dayItems(day, today, projects, blocks);
  const dayOfTime = date ?? today;
  const dialBlocks: DialBlock[] = itemsFor(dayOfTime)
    .filter((item) => item.time !== undefined)
    .map((item) => ({ start: item.time!, label: item.label, tone: item.kind }));
  const areaResults: AreaOption[] = areaQuery.trim()
    ? searchAreas(areaQuery, options, AREA_RESULTS).map((match) => match.option)
    : options.filter((option) => option.area === undefined);

  const syncMirror = () => {
    if (mirror.current && line.current) mirror.current.scrollLeft = line.current.scrollLeft;
  };

  // The field of the chip in focus gets the keyboard (the line and the area search are real inputs).
  useEffect(() => {
    if (focus === 'line') {
      line.current?.focus();
      // Only the first time: a starting text leaves the cursor at its end (focus() alone puts it at the start).
      if (!cursorPlaced.current && line.current) line.current.setSelectionRange(line.current.value.length, line.current.value.length);
      cursorPlaced.current = true;
    } else if (focus === 'area') areaInput.current?.focus();
    else (document.activeElement as HTMLElement | null)?.blur?.();
  }, [focus]);

  useEffect(() => {
    const input = line.current;
    if (input) input.setSelectionRange(input.value.length, input.value.length);
    syncMirror();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * A chip's choice goes into the line. When the line cannot hold it (the piece would sit inside
   * quotes), the chip keeps it as an override instead; either way the other source is dropped.
   */
  const choose = (kind: PieceKind, value: PieceValue, fallback: Partial<CreatorOverrides>) => {
    const written = writePiece(textRef.current, kind, value, { today, areas: options });
    const field = kind === 'time' ? 'time' : kind === 'area' ? 'area' : 'date';
    if (written !== undefined) {
      setText(written);
      setOverrides((current) => {
        const { [field]: _field, ...rest } = current;
        if (field === 'date') delete rest.kind;
        return rest;
      });
    } else setOverrides((current) => ({ ...current, ...fallback }));
  };

  const goTo = (next: Focus) => {
    if (next === 'time') {
      const items = itemsFor(dayOfTime);
      const time = draft.time ?? suggestTime(items, defaultSlot(items), dayOfTime, today, now);
      setDial(initDial({ mode: 'absolute', time }));
    }
    if (next === 'area') {
      setAreaQuery('');
      const current = draft.area;
      const at = current ? options.filter((option) => option.area === undefined).findIndex((option) => option.id === current.id) : -1;
      setAreaIndex(Math.max(0, at));
    }
    setStripLevel(0);
    setError(undefined);
    setFocus(next);
  };

  const create = async () => {
    if (busy) return;
    const mission = creatorMission(draft, projects ?? { missions: [] });
    if (!mission) {
      setError('Escreva o que é a tarefa.');
      return goTo('line');
    }
    setBusy(true);
    const ok = await onCreate(mission, mission.scheduled ? overrides.position : undefined);
    setBusy(false);
    if (ok) onClose();
    else setError('Não consegui criar a tarefa. O aviso está embaixo da página.');
  };

  const setDialState = (next: DialState) => {
    setDial(next);
    if (next.touched) choose('time', dialTime(next), { time: dialTime(next) });
  };

  /** The DayStrip moved: its day (and, below level 0, the time and the place in the day) is the chip's value. */
  const onStrip = (state: DayStripState) => {
    setStripLevel(state.level);
    const touched = state.level > 0 || state.date !== (draft.date ?? today);
    if (!touched) return;
    const outcome = reduceDayStrip(state, { type: 'key', key: 'Enter' }, {
      today, min: today, items: itemsFor(state.date), now, ...(draft.time ? { time: draft.time } : {}),
    });
    const result = outcome.done?.type === 'commit' ? outcome.done.result : { date: state.date };
    const kind = creatorDraft(textRef.current, overridesRef.current, { today, areas: options }).kind;
    choose(kind === 'scheduled' ? 'date' : 'deadline', result.date, { date: result.date });
    if (state.level === 2 && result.time) choose('time', result.time, { time: result.time });
    setOverrides((current) => {
      const next = { ...current };
      if (result.position) next.position = result.position;
      else delete next.position;
      return next;
    });
  };

  // One listener for the creator's own keys, ahead of the fields' (see the header).
  const handle = useRef<(event: KeyboardEvent) => boolean>(() => false);
  handle.current = (event) => {
    const { key, shift } = keyInput(event);
    const raw = event.key;
    if (raw === 'Tab') {
      const at = ORDER.indexOf(focus);
      goTo(ORDER[(at + (shift ? -1 : 1) + ORDER.length) % ORDER.length]!);
      return true;
    }
    if (raw === 'Enter') {
      void create();
      return true;
    }
    if (focus === 'line') {
      if (raw === 'Escape') onClose();
      else if (raw === 'ArrowDown') goTo('date');
      else return false;
      return true;
    }
    if (raw === 'Escape') {
      // Below the day, the strip goes up a level itself.
      if (focus === 'date' && stripLevel > 0) return false;
      goTo('line');
      return true;
    }
    if (focus === 'date') {
      // Functional updates: a key can land before the field's last change re-rendered.
      if (raw === ' ') {
        const toggled = overridesRef.current.kind === undefined ? toggleDateKind(textRef.current, { today, areas: options }) : undefined;
        if (toggled !== undefined) setText(toggled);
        else setOverrides((current) => toggleKind(creatorDraft(textRef.current, current, { today, areas: options }), current));
      } else if (raw === 'Delete' || raw === 'Backspace') {
        // Both pieces go (⏳ and 📅): the chip's date is what the line says about the day.
        const noDate = writePiece(textRef.current, 'date', null, { today, areas: options });
        const cleared = noDate === undefined ? undefined : writePiece(noDate, 'deadline', null, { today, areas: options });
        if (cleared !== undefined) setText(cleared);
        setOverrides(({ position: _position, kind: _kind, date: _date, ...rest }) => (cleared !== undefined ? rest : { ...rest, date: null }));
      } else return false;
      return true;
    }
    if (focus === 'time') {
      if (raw === 'Delete' || raw === 'Backspace') {
        choose('time', null, { time: null });
        return true;
      }
      if (!dial) return false;
      // Space swaps manhã/tarde here: Tab walks the chips.
      const input = raw === ' ' ? { type: 'key' as const, key: 'Tab' } : { type: 'key' as const, key, shift, repeat: event.repeat };
      const result = reduceDial(dial, input);
      if (result.handled) setDialState(result.state);
      return true;
    }
    // Area: ↑/↓ walk the results, typing searches (the input), Backspace on an empty search clears it.
    if (raw === 'ArrowDown' || raw === 'ArrowUp') {
      const count = areaResults.length;
      if (count === 0) return true;
      const next = (areaIndex + (raw === 'ArrowDown' ? 1 : -1) + count) % count;
      setAreaIndex(next);
      const option = areaResults[next]!;
      choose('area', option, { area: option });
      return true;
    }
    if (raw === 'Backspace' && areaQuery === '') {
      choose('area', null, { area: null });
      return true;
    }
    return false;
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return;
      if (handle.current(event)) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  const onAreaQuery = (query: string) => {
    setAreaQuery(query);
    setAreaIndex(0);
    const [best] = query.trim() ? searchAreas(query, options, 1) : [];
    choose('area', best ? best.option : null, { area: best ? best.option : null });
  };

  const pieces = segments(text, draft.parsed.tokens);
  const chip = (id: Focus, content: ReactNode, tone: string, empty: boolean) => (
    <button
      type="button"
      tabIndex={-1}
      className={`creator__chip creator__chip--${tone}${empty ? ' creator__chip--empty' : ''}${focus === id ? ' creator__chip--on' : ''}`}
      onClick={() => goTo(id)}
    >
      {content}
    </button>
  );

  const legend: Legend =
    focus === 'line'
      ? [[['Enter'], 'criar'], [['Tab'], 'campos'], [['Esc'], 'fechar']]
      : [
          ...(focus === 'date'
            ? [
                ...stripLegend.filter(([keys]) => !['Enter', 'Esc', 'Tab'].includes(keys[0]!)),
                [['Espaço'], '⏳/📅'] as [string[], string],
              ]
            : focus === 'time' && dial
              ? [...dialLegend(dial).filter(([keys]) => !['Enter', 'Esc', 'Tab'].includes(keys[0]!)), [['Espaço'], 'manhã/tarde'] as [string[], string]]
              : [[['↑', '↓'], 'escolher'] as [string[], string]]),
          [['Del'], 'limpar'],
          [['Tab'], 'próximo'],
          [['Enter'], 'criar'],
          [['Esc'], 'voltar'],
        ];

  return (
    <Sheet label="NOVA TAREFA" legend={legend} onDismiss={onClose} wide className="creator">
      <div className={`creator__line${focus === 'line' ? ' creator__line--on' : ''}`} onClick={() => focus !== 'line' && goTo('line')}>
        <div className="creator__mirror" ref={mirror} aria-hidden="true">
          {pieces.map((piece, at) => (
            <span
              key={at}
              className={piece.token ? `creator__token creator__token--${piece.token.kind}${piece.token.kind === 'area' && !piece.token.match ? ' creator__token--miss' : ''}` : undefined}
            >
              {piece.text}
            </span>
          ))}
          {!text && <span className="creator__placeholder">Dentista sexta 9h #saúde</span>}
        </div>
        <input
          ref={line}
          className="creator__input"
          value={text}
          spellCheck={false}
          aria-label="Tarefa"
          onChange={(event) => {
            setText(event.target.value);
            setError(undefined);
          }}
          onKeyUp={syncMirror}
          onSelect={syncMirror}
          onInput={syncMirror}
        />
      </div>

      <div className="creator__chips">
        {chip(
          'date',
          <>
            {draft.kind === 'scheduled' ? '⏳' : '📅'} {date ? chipDate(date, today) : draft.kind === 'scheduled' ? 'Agendar' : 'Prazo'}
          </>,
          draft.kind === 'scheduled' ? 'gold' : 'rose',
          !date,
        )}
        {chip('time', <>◷ {draft.time ?? 'hora'}</>, 'gold', !draft.time)}
        {chip('area', <>{draft.area ? areaLabel(draft.area) : '📋️ Sem Categoria'}</>, 'teal', !draft.area)}
        {draft.extraDeadline && <span className="creator__chip creator__chip--rose creator__chip--static">📅 {chipDate(draft.extraDeadline, today)}</span>}
      </div>

      {focus === 'date' && (
        <div className="creator__field">
          <DayStrip
            value={{ date: date ?? today, ...(draft.time ? { time: draft.time } : {}) }}
            today={today}
            now={now}
            subject={draft.title || 'esta tarefa'}
            itemsFor={itemsFor}
            onCommit={() => {}}
            onCancel={() => goTo('line')}
            visibleDays={11}
            onChange={onStrip}
            onLegend={setStripLegend}
          />
        </div>
      )}
      {focus === 'time' && dial && (
        <div className="creator__field creator__field--dial">
          <DialFace state={dial} blocks={dialBlocks} size={196} onInput={(input) => setDialState(reduceDial(dial, input).state)} />
        </div>
      )}
      {focus === 'area' && (
        <div className="creator__field creator__field--area">
          <input
            ref={areaInput}
            className="creator__search"
            value={areaQuery}
            placeholder="Buscar área ou épico"
            spellCheck={false}
            aria-label="Área"
            onChange={(event) => onAreaQuery(event.target.value)}
          />
          <ul className="creator__results">
            {areaResults.map((option, at) => (
              <li key={`${option.area ?? ''}/${option.id}`}>
                <button
                  type="button"
                  tabIndex={-1}
                  className={`creator__result${at === areaIndex ? ' creator__result--cursor' : ''}${draft.area?.id === option.id ? ' creator__result--on' : ''}`}
                  onMouseEnter={() => setAreaIndex(at)}
                  onClick={() => {
                    setAreaIndex(at);
                    choose('area', option, { area: option });
                  }}
                >
                  {option.area !== undefined && <span className="creator__result-area">{option.area} ›</span>} {option.label}
                </button>
              </li>
            ))}
            {areaResults.length === 0 && <li className="creator__none">Nenhuma área com esse nome</li>}
          </ul>
        </div>
      )}

      {error && <p className="creator__error">{error}</p>}
    </Sheet>
  );
}
