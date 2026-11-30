import { useEffect, type ReactNode } from 'react';
import { Backlog, type BacklogView } from './Backlog.tsx';
import { WatchLaterColumn, type WatchLaterView } from './WatchLaterColumn.tsx';
import './Home.css';

/** Keyboard areas of the home screen: the routine block on top (when it's
 * on), then the two columns. */
export type Column = 'block' | 'backlog' | 'videos';

/** What a key means on the home screen; App.tsx decides what each does. */
export type HomeCommand =
  | 'left'
  | 'right'
  | 'up'
  | 'down'
  | 'move-up'
  | 'move-down'
  | 'open'
  | 'postpone'
  | 'notes'
  | 'remove'
  | 'skip'
  | 'refresh'
  | 'unbox'
  | 'toggle';

interface HomeProps {
  /** The routine block, when one is active now — shown above the columns. */
  block?: ReactNode;
  column: Column;
  /** undefined: the section is turned off in the config. */
  backlog: BacklogView | undefined;
  backlogSelected: number;
  /** Where the backlog selection is, for the legend: the comparison box
   * changes what Shift+↑/↓, Enter and Esc do. */
  backlogMode: 'plain' | 'box-open' | 'in-box';
  notesOpen: boolean;
  /** undefined: the section is turned off in the config. */
  videos: WatchLaterView | undefined;
  videoSelected: number;
  notice?: string;
  onCommand: (command: HomeCommand) => void;
  onSelect: (column: Column, index: number) => void;
  onOpenItem: (id: string) => void;
  onPostpone: (id: string) => void;
  onBoxAdd: (id: string, at?: number) => void;
  onBoxMove: (from: number, to: number) => void;
  onBoxRemove: (id: string) => void;
  onConfirmBox: () => void;
  onOpenVideo: (id: string) => void;
  onRemoveVideo: (id: string) => void;
  onRefreshVideos: () => void;
}

type Legend = [string[], string][];

const BACKLOG_LEGEND: Record<HomeProps['backlogMode'], Legend> = {
  plain: [
    [['←', '→'], 'coluna'],
    [['↑', '↓'], 'escolher'],
    [['Shift', '↑', '↓'], 'comparar'],
    [['Enter'], 'abrir'],
    [['A'], 'adiar'],
    [['N'], 'notas'],
  ],
  'box-open': [
    [['←', '→'], 'coluna'],
    [['↑', '↓'], 'escolher'],
    [['Shift', '↑', '↓'], 'levar ao box'],
    [['Enter'], 'abrir'],
    [['A'], 'adiar'],
    [['N'], 'notas'],
  ],
  'in-box': [
    [['↑', '↓'], 'escolher'],
    [['Shift', '↑', '↓'], 'reordenar'],
    [['Enter'], 'confirmar ordem'],
    [['Esc'], 'tirar do box'],
  ],
};

const BLOCK_LEGEND: Legend = [
  [['↑', '↓'], 'escolher'],
  [['C'], 'concluir'],
  [['Enter'], 'iniciar bloco'],
  [['←', '→'], 'coluna'],
];

const VIDEOS_LEGEND: Legend = [
    [['←', '→'], 'coluna'],
    [['↑', '↓'], 'escolher'],
    [['Enter'], 'assistir'],
    [['R'], 'remover'],
    [['P'], 'pular'],
    [['U'], 'atualizar'],
];

/** Typing fields own every key; buttons only own the keys that press them. */
function ownedByTarget(event: KeyboardEvent): boolean {
  const target = event.target instanceof HTMLElement ? event.target : null;
  if (target?.closest('input, textarea, select, [contenteditable="true"]')) return true;
  return (event.key === 'Enter' || event.key === ' ') && target?.closest('button, a') != null;
}

function commandFor(event: KeyboardEvent): HomeCommand | undefined {
  const key = event.key.toLowerCase();
  if (key === 'arrowleft' || key === 'h') return 'left';
  if (key === 'arrowright' || key === 'l') return 'right';
  if (key === 'arrowup' || key === 'k') return event.shiftKey ? 'move-up' : 'up';
  if (key === 'arrowdown' || key === 'j') return event.shiftKey ? 'move-down' : 'down';
  if (key === 'enter') return 'open';
  if (key === 'escape') return 'unbox';
  if (key === ' ') return 'toggle';
  return ({ a: 'postpone', n: 'notes', r: 'remove', p: 'skip', u: 'refresh', c: 'toggle' } as const)[key];
}

/**
 * Home screen inside the Brave new tab: active block on top, then two
 * columns (backlog | watch later). Keyboard-first: every action has a key,
 * shown in the legend for the active column; the mouse is an alternative.
 */
export function Home(props: HomeProps) {
  const { column, onCommand } = props;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey || ownedByTarget(event)) return;
      const command = commandFor(event);
      if (command === undefined) return;
      event.preventDefault();
      onCommand(command);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCommand]);

  return (
    <div className="home">
      {props.block && <div className="home__block">{props.block}</div>}
      <div className="home__columns">
        {props.backlog && (
          <Backlog
            view={props.backlog}
            selected={column === 'backlog' ? props.backlogSelected : -1}
            notesOpen={props.notesOpen}
            onSelect={(index) => props.onSelect('backlog', index)}
            onOpen={props.onOpenItem}
            onPostpone={props.onPostpone}
            onBoxAdd={props.onBoxAdd}
            onBoxMove={props.onBoxMove}
            onBoxRemove={props.onBoxRemove}
            onConfirm={props.onConfirmBox}
          />
        )}
        {props.videos && (
          <WatchLaterColumn
            view={props.videos}
            selected={column === 'videos' ? props.videoSelected : -1}
            onSelect={(index) => props.onSelect('videos', index)}
            onOpen={props.onOpenVideo}
            onRemove={props.onRemoveVideo}
            onRefresh={props.onRefreshVideos}
          />
        )}
      </div>
      <p className="home__keys keys" aria-hidden="true">
        {(column === 'block' ? BLOCK_LEGEND : column === 'backlog' ? BACKLOG_LEGEND[props.backlogMode] : VIDEOS_LEGEND).map(([keys, label]) => (
          <span key={label}>
            {keys.map((key) => (
              <kbd key={key}>{key}</kbd>
            ))}{' '}
            {label}
          </span>
        ))}
      </p>
      {props.notice && <p className="home__notice">{props.notice}</p>}
    </div>
  );
}
