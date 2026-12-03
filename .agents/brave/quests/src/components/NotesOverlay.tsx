/**
 * Notas e recursos (N): the vault's notes without Obsidian. On the left, a
 * search box over the folder tree: typing filters by name and content (the
 * service's search), the arrows go down into the list and walk the tree. On
 * the right, the note in the live preview editor (editor/NoteEditor.tsx), or
 * an attachment (image, PDF). Links inside a note open here; a link to a note
 * that does not exist opens it empty, and it is created at the first word.
 *
 * Keys (also in the legend): type to search, ↓/↑ between the box and the list,
 * ←→ fold folders, Enter opens (the cursor goes to the note), Esc in the note
 * comes back to the list, Tab goes to the note, F2 renames, Alt+← goes back to
 * the previous note, Esc in the list closes.
 *
 * Order and place are free (Shift+↑↓ among siblings, Shift+← out of the
 * folder, Shift+→ into the folder above; the service keeps the order in
 * Recursos/.ordem-notas.json and rewrites links on a move). The folder
 * Prática/ is never listed. Above a note, the tasks of Projetos that link it
 * (Alt+T goes to the task: Ctrl+T belongs to the browser, which never hands it
 * to the page). A PDF opens in a new tab, in the browser's own viewer; other
 * files that are not Markdown show as raw text.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { Overlay } from './Overlay.tsx';
import { NoteEditor, type EditorStatus } from './editor/NoteEditor.tsx';
import type { EditorHost } from './editor/livePreview.ts';
import {
  attachmentUrl, fetchNoteTasks, fetchTree, moveEntry, pdfAddress, readNote, readRaw, renameEntry, resolveLink, saveNote, searchVault,
  type NoteTask, type SearchHit, type TreeEntry,
} from '../vaultApi.ts';
import { foldersAbove, isHiddenPath, newNotePath, planMove, treeLeft, treeRight, treeRows, visibleTree, type MoveAction, type TreeRow } from '../notesTree.ts';
import { baseName, folderOf, isImage, isMedia, isPdf } from '../noteText.ts';
import { normalize } from '../palette.ts';
import type { Legend } from '../sections.ts';
import './NotesOverlay.css';

interface NotesOverlayProps {
  /** A note (or attachment) to open right away. */
  at?: string | undefined;
  /** Alt+T on a note: open Projetos on this task (the screen hands over; Home's `onOpenProjects({ mission })`). */
  onOpenTask?: ((id: string) => void) | undefined;
  onClose: () => void;
}

type Item =
  | { kind: 'tree'; row: TreeRow }
  | { kind: 'hit'; hit: SearchHit }
  | { kind: 'create'; name: string };

type Focus = 'search' | 'list' | 'editor';

const STATUS_TEXT: Record<EditorStatus, string> = {
  loading: 'abrindo…',
  saved: 'salvo',
  editing: 'editando',
  saving: 'salvando…',
  missing: 'nova: nasce ao escrever',
  error: 'não salvou',
  conflict: 'conflito',
};

const pathOf = (item: Item | undefined) => (item?.kind === 'tree' ? item.row.entry.path : item?.kind === 'hit' ? item.hit.path : undefined);
const kindOf = (item: Item | undefined) => (item?.kind === 'tree' ? item.row.entry.kind : item?.kind === 'hit' ? item.hit.kind : undefined);

export function NotesOverlay({ at, onOpenTask, onClose }: NotesOverlayProps) {
  const [tree, setTree] = useState<TreeEntry[] | 'loading' | 'error'>('loading');
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<{ query: string; hits: SearchHit[] }>();
  const [folders, setFolders] = useState<ReadonlySet<string>>(() => new Set(at ? foldersAbove(at) : []));
  const [selected, setSelected] = useState(0);
  const [focus, setFocus] = useState<Focus>(at && !isPdf(at) ? 'editor' : 'search');
  const [current, setCurrent] = useState<string | undefined>(at && !isPdf(at) ? at : undefined);
  const [tasks, setTasks] = useState<NoteTask[]>([]);
  const [picking, setPicking] = useState<number>();
  const [history, setHistory] = useState<string[]>([]);
  const [status, setStatus] = useState<{ value: EditorStatus; detail?: string }>({ value: 'loading' });
  const [renaming, setRenaming] = useState<{ path: string; text: string }>();
  const [notice, setNotice] = useState<string>();
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const focusEditor = useRef<(() => void) | undefined>(undefined);

  const loadTree = () => void fetchTree().then((entries) => setTree(entries ?? 'error'));
  useEffect(loadTree, []);
  // What Notas lists: the tree without Prática/ (the full one stays for moves).
  const shown = useMemo(() => (Array.isArray(tree) ? visibleTree(tree) : undefined), [tree]);

  // A PDF asked for at the start goes straight to a tab.
  useEffect(() => {
    if (at && isPdf(at)) window.open(pdfAddress(at), '_blank');
  }, [at]);

  // The tasks of Projetos that link the open note.
  useEffect(() => {
    setTasks([]);
    setPicking(undefined);
    if (!current || !/\.md$/i.test(current)) return;
    let stale = false;
    void fetchNoteTasks(current).then((found) => !stale && setTasks(found ?? []));
    return () => {
      stale = true;
    };
  }, [current]);

  // The service's search, a moment after typing stops; an older answer never replaces a newer one.
  const trimmed = query.trim();
  useEffect(() => {
    if (!trimmed) return;
    let stale = false;
    const timer = window.setTimeout(() => void searchVault(trimmed, 60).then((found) => !stale && setHits({ query: trimmed, hits: (found ?? []).filter((hit) => !isHiddenPath(hit.path)) })), 120);
    return () => {
      stale = true;
      window.clearTimeout(timer);
    };
  }, [trimmed]);

  const items: Item[] = useMemo(() => {
    if (!trimmed) return shown ? treeRows(shown, folders).map((row) => ({ kind: 'tree' as const, row })) : [];
    const found = hits?.hits ?? [];
    const exact = found.some((hit) => hit.kind === 'nota' && normalize(baseName(hit.path)) === normalize(trimmed.split('/').pop()!));
    return [...found.map((hit) => ({ kind: 'hit' as const, hit })), ...(exact ? [] : [{ kind: 'create' as const, name: trimmed }])];
  }, [trimmed, shown, folders, hits]);
  const index = Math.min(selected, Math.max(0, items.length - 1));
  const item = items[index];

  useEffect(() => {
    if (focus === 'search') searchRef.current?.focus();
    else if (focus === 'list') listRef.current?.focus();
    else focusEditor.current?.();
  }, [focus]);

  useEffect(() => {
    listRef.current?.querySelector('.notes__item--selected')?.scrollIntoView({ block: 'nearest' });
  }, [index, items]);

  /** Shows a file on the right; notes take the cursor unless `stay`. */
  const open = (path: string, { stay = false, back = false } = {}) => {
    if (isPdf(path)) {
      // The browser's own viewer, in a new tab; the screen stays where it was.
      window.open(pdfAddress(path), '_blank');
      return setNotice('PDF aberto em outra aba.');
    }
    if (current && current !== path && !back) setHistory((list) => [...list.slice(-30), current]);
    setCurrent(path);
    setNotice(undefined);
    setFolders((open) => new Set([...open, ...foldersAbove(path)]));
    if (!stay && /\.md$/i.test(path)) setFocus('editor');
  };

  /** The list's selection on the open file (after Esc in the editor), in the tree when there is no search. */
  const backToList = () => {
    // The selection always lands on the open note: a search that doesn't list it gives way to the tree.
    const listed = trimmed && current ? items.findIndex((entry) => pathOf(entry) === current) : -1;
    if (listed >= 0) setSelected(listed);
    else if (current && shown) {
      if (trimmed) setQuery('');
      const rows = treeRows(shown, new Set([...folders, ...foldersAbove(current)]));
      const at = rows.findIndex((row) => row.entry.path === current);
      if (at >= 0) setSelected(at);
    }
    setFocus('list');
  };

  const createNote = async (name: string) => {
    const resolved = name.includes('/') ? undefined : await resolveLink(name, current ?? '');
    const path = resolved?.create ?? newNotePath(name, '');
    if (!path) return setNotice('Nome de nota inválido.');
    const result = await saveNote(path, '', null);
    if (!result.ok && !result.conflict) return setNotice(`Não deu para criar: ${result.reason}`);
    setQuery('');
    loadTree();
    open(path);
  };

  const activate = (target: Item | undefined) => {
    if (!target) return;
    if (target.kind === 'create') return void createNote(target.name);
    if (target.kind === 'tree' && target.row.entry.kind === 'pasta') {
      const path = target.row.entry.path;
      return setFolders((open) => {
        const next = new Set(open);
        if (next.has(path)) next.delete(path);
        else next.add(path);
        return next;
      });
    }
    const path = pathOf(target);
    if (!path) return;
    if (target.kind === 'hit' && target.hit.kind === 'pasta') {
      setQuery('');
      setFolders((open) => new Set([...open, ...foldersAbove(`${path}/x`)]));
      return;
    }
    open(path);
  };

  const rename = async (from: string, name: string) => {
    const clean = name.trim().replace(/[\\/:*?"<>|]/g, '');
    const extension = /\.[^./]+$/.exec(from)?.[0] ?? '';
    const to = `${folderOf(from) ? `${folderOf(from)}/` : ''}${clean}${extension}`;
    setRenaming(undefined);
    if (!clean || to === from) return setFocus('list');
    const result = await renameEntry(from, to);
    if (!result.ok) {
      setNotice(`Não deu para renomear: ${result.reason}`);
      return setFocus('list');
    }
    setNotice(result.links ? `Renomeada; ${result.links} ${result.links === 1 ? 'link atualizado' : 'links atualizados'}.` : 'Renomeada.');
    if (current === from) setCurrent(result.path ?? to);
    setHits(undefined);
    loadTree();
    setFocus('list');
  };

  /** Shift+arrows on a tree row: order and place. The service moves the file, fixes the links and keeps the order. */
  const moveRow = async (action: MoveAction) => {
    if (!Array.isArray(tree) || !item || item.kind !== 'tree') return;
    if (status.value === 'editing' || status.value === 'saving') return setNotice('Espere a nota salvar antes de mover.');
    const from = item.row.entry.path;
    const plan = planMove(tree, from, action);
    if (!plan) return;
    if ('why' in plan) return setNotice(plan.why);
    const result = await moveEntry(plan.from, plan.folder, plan.order);
    if (!result.ok) return setNotice(`Não deu para mover: ${result.reason}`);
    const to = result.path ?? from;
    if (to !== from) {
      if (current === from) setCurrent(to);
      else if (current?.startsWith(`${from}/`)) setCurrent(`${to}${current.slice(from.length)}`);
      setNotice(result.links ? `Movida; ${result.links} ${result.links === 1 ? 'link atualizado' : 'links atualizados'}.` : 'Movida.');
    }
    const entries = await fetchTree();
    if (!entries) return setTree('error');
    setTree(entries);
    const unfolded = new Set(action === 'in' ? [...folders, plan.folder] : folders);
    setFolders(unfolded);
    const at = treeRows(visibleTree(entries), unfolded).findIndex((row) => row.entry.path === to);
    if (at >= 0) setSelected(at);
  };

  /** Alt+T: to the task in Projetos; with several, a list to choose from. */
  const goToTask = () => {
    if (!tasks.length || !onOpenTask) return;
    if (tasks.length === 1) return onOpenTask(tasks[0]!.id);
    setPicking(0);
  };

  const goBack = () => {
    const previous = history[history.length - 1];
    if (!previous) return;
    setHistory((list) => list.slice(0, -1));
    open(previous, { back: true });
  };

  // --- Keyboard: the list (the box and the editor handle their own keys) ---------------

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (renaming || event.defaultPrevented) return;
      if (event.altKey && event.key === 'ArrowLeft') {
        event.preventDefault();
        return goBack();
      }
      if (event.altKey && !event.ctrlKey && !event.metaKey && event.key.toLowerCase() === 't' && focus !== 'search' && tasks.length) {
        event.preventDefault();
        return goToTask();
      }
      if (focus !== 'list' || event.ctrlKey || event.metaKey || event.altKey) return;
      const key = event.key;
      const done = () => event.preventDefault();
      if (event.shiftKey && key.startsWith('Arrow')) {
        done();
        if (trimmed) return;
        const action: MoveAction = key === 'ArrowUp' ? 'up' : key === 'ArrowDown' ? 'down' : key === 'ArrowLeft' ? 'out' : 'in';
        return void moveRow(action);
      }
      if (key === 'Escape') return done(), onClose();
      if (key === 'ArrowUp') return done(), index === 0 ? setFocus('search') : setSelected(index - 1);
      if (key === 'ArrowDown') return done(), setSelected(Math.min(items.length - 1, index + 1));
      if (key === 'Enter') return done(), activate(item);
      if (key === 'Tab') return done(), current && setFocus('editor');
      if (key === 'F2' && pathOf(item) && item?.kind !== 'create') {
        done();
        const path = pathOf(item)!;
        return setRenaming({ path, text: kindOf(item) === 'pasta' ? path.split('/').pop()! : baseName(path) });
      }
      if ((key === 'ArrowLeft' || key === 'ArrowRight') && !trimmed && shown) {
        done();
        const rows = treeRows(shown, folders);
        if (key === 'ArrowLeft') {
          const move = treeLeft(rows, index);
          if (move.close) setFolders((open) => new Set([...open].filter((path) => path !== move.close && !path.startsWith(`${move.close}/`))));
          return setSelected(move.select);
        }
        const move = treeRight(rows, index);
        if (move === 'file') return activate(item);
        if (move.open) setFolders((open) => new Set([...open, move.open!]));
        return setSelected(move.select);
      }
      // Typing anywhere in the list goes to the box (the key itself lands there).
      if (key.length === 1 && key !== ' ') setFocus('search');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // The task list (Alt+T with several tasks): its own keys, ahead of the editor's.
  useEffect(() => {
    if (picking === undefined) return;
    const onKey = (event: KeyboardEvent) => {
      const key = event.key;
      const choose = /^[1-9]$/.test(key) ? Number(key) - 1 : undefined;
      if (key === 'Escape') setPicking(undefined);
      else if (key === 'ArrowDown') setPicking(Math.min(tasks.length - 1, picking + 1));
      else if (key === 'ArrowUp') setPicking(Math.max(0, picking - 1));
      else if (key === 'Enter') onOpenTask?.(tasks[picking]!.id);
      else if (choose !== undefined && tasks[choose]) onOpenTask?.(tasks[choose]!.id);
      else return;
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  // --- The editor's host: links and embeds resolve against the open note ---------------

  const host: Omit<EditorHost, 'path' | 'depth'> = {
    follow: (link, kind) => {
      if (kind === 'url') return void window.open(link, '_blank', 'noopener');
      void resolveLink(kind === 'wiki' ? link : decodeURIComponent(link), current ?? '').then((resolved) => {
        if (!resolved) return setNotice('Serviço flow-brave fora do ar.');
        if (resolved.kind === 'externo' && resolved.url) return void window.open(resolved.url, '_blank', 'noopener');
        const path = resolved.exists ? resolved.path : resolved.create;
        if (path) open(path);
      });
    },
    resolve: async (link) => {
      const resolved = await resolveLink(link, current ?? '');
      return resolved && { path: resolved.path, exists: resolved.exists, section: resolved.section };
    },
    attachment: attachmentUrl,
    read: async (path) => (await readNote(path))?.text,
  };

  // --- Legend ------------------------------------------------------------------------

  const legend: Legend = renaming
    ? [[['Enter'], 'renomear'], [['Esc'], 'cancelar']]
    : picking !== undefined
      ? [[['↑', '↓'], 'escolher'], [['Enter'], 'ir à tarefa'], [['Esc'], 'cancelar']]
    : focus === 'editor'
      ? [
          [['Esc'], 'lista'],
          [['Ctrl', 'Enter'], 'seguir link ou marcar tarefa'],
          ...(tasks.length ? ([[['Alt', 'T'], tasks.length > 1 ? 'tarefas' : 'tarefa']] as Legend) : []),
          [['Ctrl', 'S'], 'salvar agora'],
        ]
      : focus === 'search'
        ? [[['digite'], 'buscar por nome e conteúdo'], [['↓'], 'lista'], [['Enter'], 'abrir'], [['Esc'], trimmed ? 'limpar' : 'fechar']]
        : [
            [['↑', '↓'], 'escolher'],
            ...(!trimmed ? ([[['←', '→'], 'pastas'], [['Shift', '↑', '↓'], 'ordem'], [['Shift', '←', '→'], 'tirar da pasta / pôr na de cima']] as Legend) : []),
            [['Enter'], item?.kind === 'create' ? 'criar' : kindOf(item) === 'pasta' ? 'abrir pasta' : 'abrir'],
            ...(current ? ([[['Tab'], 'nota']] as Legend) : []),
            [['F2'], 'renomear'],
            ...(history.length ? ([[['Alt', '←'], 'voltar']] as Legend) : []),
            [['Esc'], 'fechar'],
          ];

  // --- Drawing ------------------------------------------------------------------------

  const isNote = current !== undefined && /\.md$/i.test(current);
  const searching = trimmed && hits?.query !== trimmed;

  return (
    <Overlay variant="notes" label="NOTAS E RECURSOS" onClose={onClose} legend={legend} notice={notice ?? (status.value === 'conflict' || status.value === 'error' ? status.detail : undefined)}>
      <div className="notes">
        <aside className={`notes__side${focus !== 'editor' ? ' notes__side--active' : ''}`}>
          <input
            ref={searchRef}
            className="notes__search"
            placeholder="Buscar notas e recursos"
            value={query}
            spellCheck={false}
            onFocus={() => setFocus('search')}
            onChange={(event) => {
              setQuery(event.target.value);
              setSelected(0);
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown' && items.length) setFocus('list');
              else if (event.key === 'Enter') activate(items[0]);
              else if (event.key === 'Escape') trimmed ? setQuery('') : onClose();
              else if (event.key === 'Tab' && current) setFocus('editor');
              else return;
              event.preventDefault();
            }}
          />
          <div ref={listRef} className="notes__list" tabIndex={-1} onFocus={() => focus !== 'list' && setFocus('list')} role="listbox">
            {tree === 'loading' && <p className="notes__empty">Carregando…</p>}
            {tree === 'error' && <p className="notes__empty">Serviço flow-brave fora do ar.</p>}
            {searching && !hits && <p className="notes__empty">Buscando…</p>}
            {items.map((entry, at) => {
              const path = pathOf(entry);
              const isSelected = at === index && focus === 'list';
              const className = `notes__item${isSelected ? ' notes__item--selected' : ''}${path && path === current ? ' notes__item--current' : ''}`;
              const choose = () => {
                setSelected(at);
                setFocus('list');
                activate(entry);
              };
              if (renaming && path === renaming.path)
                return (
                  <input
                    key={path}
                    className="notes__rename"
                    autoFocus
                    value={renaming.text}
                    onChange={(event) => setRenaming({ ...renaming, text: event.target.value })}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') void rename(renaming.path, renaming.text);
                      else if (event.key === 'Escape') (setRenaming(undefined), setFocus('list'));
                      else return;
                      event.preventDefault();
                      event.stopPropagation();
                    }}
                    onBlur={() => setRenaming(undefined)}
                  />
                );
              if (entry.kind === 'create')
                return (
                  <button key="create" type="button" tabIndex={-1} className={`${className} notes__item--create`} onClick={choose}>
                    <span className="notes__icon">＋</span> Criar nota “{entry.name}”
                  </button>
                );
              if (entry.kind === 'tree') {
                const { row } = entry;
                return (
                  <button key={row.entry.path} type="button" tabIndex={-1} className={className} style={{ paddingLeft: `${0.6 + row.depth * 1}rem` }} onClick={choose}>
                    <span className="notes__icon">{row.entry.kind === 'pasta' ? (row.open ? '▾' : '▸') : iconOf(row.entry.path, row.entry.kind)}</span>
                    <span className={`notes__name notes__name--${row.entry.kind}`}>{row.entry.kind === 'nota' ? baseName(row.entry.name) : row.entry.name}</span>
                  </button>
                );
              }
              const { hit } = entry;
              return (
                <button key={hit.path} type="button" tabIndex={-1} className={`${className} notes__item--hit`} onClick={choose}>
                  <span className="notes__hit-head">
                    <span className="notes__icon">{hit.kind === 'pasta' ? '▸' : iconOf(hit.path, hit.kind)}</span>
                    <span className={`notes__name notes__name--${hit.kind}`}>{hit.kind === 'nota' ? baseName(hit.path) : hit.name}</span>
                    {folderOf(hit.path) && <span className="notes__folder">{folderOf(hit.path)}</span>}
                  </span>
                  {hit.snippets.slice(0, 2).map((snippet) => (
                    <span key={snippet.line} className="notes__snippet">
                      {snippet.text}
                    </span>
                  ))}
                </button>
              );
            })}
          </div>
        </aside>
        <section className={`notes__main${focus === 'editor' ? ' notes__main--active' : ''}`}>
          {current ? (
            <>
              <header className="notes__head">
                <span className="notes__crumbs">
                  {folderOf(current) && <span className="notes__crumb-folder">{folderOf(current).replaceAll('/', ' / ')} /</span>}
                  <span className="notes__crumb-name">{isNote ? baseName(current) : current.split('/').pop()}</span>
                </span>
                {isNote && <span className={`notes__status notes__status--${status.value}`}>{STATUS_TEXT[status.value]}</span>}
              </header>
              {tasks.length > 0 && (
                <div className="notes__tasks" role="list" aria-label="Tarefas que linkam esta nota">
                  <span className="notes__tasks-label">TAREFAS</span>
                  {tasks.map((task, at) => (
                    <button
                      key={task.id}
                      type="button"
                      tabIndex={-1}
                      role="listitem"
                      className={`notes__task${task.done ? ' notes__task--done' : ''}${picking === at ? ' notes__task--picked' : ''}`}
                      title={task.area ? `${task.area}: ${task.title}` : task.title}
                      onClick={() => onOpenTask?.(task.id)}
                    >
                      {picking !== undefined && <kbd>{at + 1}</kbd>}
                      {task.title}
                    </button>
                  ))}
                  {picking === undefined && <kbd className="notes__tasks-key">Alt+T</kbd>}
                </div>
              )}
              <div className="notes__body" onMouseDown={() => isNote && focus !== 'editor' && setFocus('editor')}>
                {isNote ? (
                  <NoteEditor
                    key={current}
                    path={current}
                    host={host}
                    focusRef={focusEditor}
                    autoFocus={focus === 'editor'}
                    onEscape={backToList}
                    onStatus={(value, detail) => setStatus({ value, ...(detail ? { detail } : {}) })}
                  />
                ) : (
                  <Attachment path={current} />
                )}
              </div>
            </>
          ) : (
            <p className="notes__placeholder">
              Escolha uma nota à esquerda, ou digite para buscar.
              <br />
              Um nome que não existe vira uma nota nova.
            </p>
          )}
        </section>
      </div>
    </Overlay>
  );
}

/** The text of a file that is not Markdown (.csv, .json, .txt, code...): monospaced, read only. */
function RawText({ path }: { path: string }) {
  const [raw, setRaw] = useState<{ path: string; text?: string; reason?: string }>();
  useEffect(() => {
    let stale = false;
    void readRaw(path).then((result) => !stale && setRaw(result.ok ? { path, text: result.text } : { path, reason: result.reason }));
    return () => {
      stale = true;
    };
  }, [path]);
  if (raw?.path !== path) return <p className="notes__placeholder">Carregando…</p>;
  if (raw.text === undefined) return <p className="notes__placeholder">{raw.reason}</p>;
  return (
    <pre className="notes__raw" tabIndex={0}>
      {raw.text}
    </pre>
  );
}

function iconOf(path: string, kind: string) {
  if (kind === 'nota') return '·';
  if (isImage(path)) return '▣';
  if (isPdf(path)) return '▤';
  return '◦';
}

/** An image (or audio, video) of the vault, fetched as a blob (the service needs the page's Origin). */
function Attachment({ path }: { path: string }) {
  const [url, setUrl] = useState<string | null>();
  const blob = isImage(path) || isMedia(path);
  useEffect(() => {
    setUrl(undefined);
    if (blob) void attachmentUrl(path).then((value) => setUrl(value ?? null));
  }, [path, blob]);
  if (!blob) return <RawText path={path} />;
  if (url === undefined) return <p className="notes__placeholder">Carregando…</p>;
  if (url === null) return <p className="notes__placeholder">Não consegui abrir este arquivo.</p>;
  if (isImage(path)) return <img className="notes__image" src={url} alt={path} />;
  return (
    <p className="notes__placeholder">
      Sem pré-visualização. <a href={url} download={path.split('/').pop()}>Baixar</a>
    </p>
  );
}
