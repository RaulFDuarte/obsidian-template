/**
 * A vault note in CodeMirror 6 with live preview (livePreview.ts), saved by
 * itself: a moment after typing stops, when it closes, and before another note
 * opens. It reads the note's version and saves against it; when the vault
 * changed meanwhile (409) the two sides are merged line by line, and if both
 * touched the same lines the vault's text stays and this side goes to a copy
 * (noteSync.ts). Nothing typed is lost. While nothing is pending, changes made
 * elsewhere (Obsidian, the phone) show up on their own.
 *
 * API
 *   <NoteEditor path="Recursos/Ideia.md" host={…} onStatus={…} onEscape={…} focusRef={…} />
 * - `host`: what links and embeds need (EditorHost without `path`/`depth`).
 * - `onStatus(status, detail?)`: 'loading' | 'saved' | 'editing' | 'saving' | 'missing' | 'error' | 'conflict'.
 * - `onEscape()`: Esc in the editor (the screen moves the keyboard elsewhere).
 * - `focusRef`: set to a function that focuses the editor.
 */

import { useEffect, useRef, type MutableRefObject } from 'react';
import { Annotation, EditorState, type Extension } from '@codemirror/state';
import { EditorView, keymap, placeholder, drawSelection } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentLess, indentMore } from '@codemirror/commands';
import { readNote, saveNote } from '../../vaultApi.ts';
import { conflictCopyPath, minimalChange, planConflict } from '../../noteSync.ts';
import { linkAt, livePreview, type EditorHost } from './livePreview.ts';
import { continueList, taskAt, toggledStatus } from './markdownEdit.ts';
import './NoteEditor.css';

export type EditorStatus = 'loading' | 'saved' | 'editing' | 'saving' | 'missing' | 'error' | 'conflict';

interface NoteEditorProps {
  path: string;
  host: Omit<EditorHost, 'path' | 'depth'>;
  onStatus: (status: EditorStatus, detail?: string) => void;
  onEscape: () => void;
  focusRef?: MutableRefObject<(() => void) | undefined>;
  /** Put the cursor in the editor when the note loads. */
  autoFocus?: boolean;
}

/** Changes that came from the vault, not from typing: they don't schedule a save. */
const fromVault = Annotation.define<boolean>();

const SAVE_AFTER_MS = 700;
const POLL_MS = 4000;

/** Enter continues a list (or ends it on an empty item). */
function enterInList(view: EditorView): boolean {
  const range = view.state.selection.main;
  if (!range.empty) return false;
  const line = view.state.doc.lineAt(range.head);
  if (range.head !== line.to) return false;
  const next = continueList(line.text);
  if (!next) return false;
  if (next.kind === 'end') view.dispatch({ changes: { from: line.from, to: line.to, insert: '' }, selection: { anchor: line.from } });
  else view.dispatch({ changes: { from: range.head, insert: next.insert }, selection: { anchor: range.head + next.insert.length }, scrollIntoView: true });
  return true;
}

/** Ctrl+Enter: follow the link under the cursor, or toggle the line's checkbox. */
function followOrToggle(follow: EditorHost['follow']) {
  return (view: EditorView): boolean => {
    const head = view.state.selection.main.head;
    const link = linkAt(view.state, head);
    if (link) {
      follow(link.link, link.kind);
      return true;
    }
    const line = view.state.doc.lineAt(head);
    const task = taskAt(line.text);
    if (!task) return false;
    view.dispatch({ changes: { from: line.from + task.boxFrom + 1, to: line.from + task.boxFrom + 2, insert: toggledStatus(task.status) } });
    return true;
  };
}

export function NoteEditor({ path, host, onStatus, onEscape, focusRef, autoFocus = true }: NoteEditorProps) {
  const parent = useRef<HTMLDivElement>(null);
  // The latest callbacks, for the editor built once per note.
  const latest = useRef({ host, onStatus, onEscape });
  latest.current = { host, onStatus, onEscape };

  useEffect(() => {
    let disposed = false;
    let view: EditorView | undefined;
    /** What the vault had when last read or saved (the merge base), and its version (null: create). */
    let base = '';
    let version: string | null = null;
    let timer: number | undefined;
    let saving = false;
    let again = false;
    const status = (value: EditorStatus, detail?: string) => {
      if (!disposed) latest.current.onStatus(value, detail);
    };

    const setText = (text: string) => {
      if (!view) return;
      const change = minimalChange(view.state.doc.toString(), text);
      if (change) view.dispatch({ changes: change, annotations: fromVault.of(true) });
    };

    const save = async (): Promise<void> => {
      window.clearTimeout(timer);
      timer = undefined;
      if (!view) return;
      if (saving) {
        again = true;
        return;
      }
      const sent = view.state.doc.toString();
      if (sent === base && version !== null) return status('saved');
      saving = true;
      status('saving');
      const result = await saveNote(path, sent, version);
      saving = false;
      if (result.ok) {
        base = sent;
        version = result.version;
      } else if (result.conflict) {
        const mine = view.state.doc.toString();
        const plan = planConflict(base, mine, { text: result.text, version: result.version });
        if (plan.kind === 'recreate') version = null;
        else if (plan.kind === 'merged') {
          base = result.text!;
          version = plan.version;
          if (!disposed) setText(plan.text);
          again = true;
        } else {
          const copy = conflictCopyPath(path, new Date());
          const kept = await saveNote(copy, plan.mine, null);
          base = plan.theirs;
          version = plan.version;
          if (!disposed) setText(plan.theirs);
          status(
            'conflict',
            kept.ok
              ? `A nota mudou fora daqui nas mesmas linhas. Ficou a versão do vault; a sua está em ${copy}.`
              : `A nota mudou fora daqui e não consegui guardar a sua versão (${kept.reason}). Copie o texto antes de sair.`
          );
          if (!kept.ok) setText(plan.mine);
          return;
        }
        again = true;
      } else {
        status('error', result.reason);
        return;
      }
      if (again || (view && view.state.doc.toString() !== base)) {
        again = false;
        return save();
      }
      status('saved');
    };

    const schedule = () => {
      window.clearTimeout(timer);
      status('editing');
      timer = window.setTimeout(() => void save(), SAVE_AFTER_MS);
    };

    const extensions: Extension[] = [
      livePreview({ ...latest.current.host, follow: (link, kind) => latest.current.host.follow(link, kind), path, depth: 0 }),
      history(),
      drawSelection(),
      placeholder('Escreva aqui…'),
      keymap.of([
        { key: 'Enter', run: enterInList },
        { key: 'Mod-Enter', run: followOrToggle((link, kind) => latest.current.host.follow(link, kind)) },
        { key: 'Mod-s', run: () => (void save(), true) },
        { key: 'Escape', run: () => (void save(), latest.current.onEscape(), true) },
        { key: 'Tab', run: indentMore },
        { key: 'Shift-Tab', run: indentLess },
        ...defaultKeymap,
        ...historyKeymap,
      ]),
      EditorView.updateListener.of((update) => {
        if (update.docChanged && !update.transactions.some((tr) => tr.annotation(fromVault))) schedule();
      }),
      EditorView.contentAttributes.of({ spellcheck: 'true', lang: 'pt-BR' }),
    ];

    status('loading');
    void readNote(path).then((note) => {
      if (disposed || !parent.current) return;
      if (note === undefined) return status('error', 'Serviço flow-brave fora do ar.');
      base = note?.text ?? '';
      version = note?.version ?? null;
      view = new EditorView({ parent: parent.current, state: EditorState.create({ doc: base, extensions }) });
      if (focusRef) focusRef.current = () => view?.focus();
      if (autoFocus) {
        view.focus();
        // Start after the frontmatter, as Obsidian does.
        const after = /^---\n[\s\S]*?\n---\n?/.exec(base)?.[0].length ?? 0;
        view.dispatch({ selection: { anchor: Math.min(after, base.length) } });
      }
      status(note === null ? 'missing' : 'saved');
    });

    // Changes made elsewhere come in while nothing here is pending.
    const poll = window.setInterval(() => {
      if (!view || saving || timer !== undefined || version === null || document.hidden) return;
      void readNote(path).then((note) => {
        if (disposed || !view || saving || timer !== undefined || !note || note.version === version) return;
        if (view.state.doc.toString() !== base) return; // typed while reading: the save will merge
        base = note.text;
        version = note.version;
        setText(note.text);
      });
    }, POLL_MS);

    const flush = () => {
      if (view && (timer !== undefined || view.state.doc.toString() !== base)) void save();
    };
    window.addEventListener('pagehide', flush);

    return () => {
      flush();
      disposed = true;
      window.clearInterval(poll);
      window.removeEventListener('pagehide', flush);
      if (focusRef) focusRef.current = undefined;
      // Let the last save read the text before the view goes.
      const last = view;
      window.setTimeout(() => last?.destroy(), 0);
      parent.current?.replaceChildren();
    };
  }, [path]); // eslint-disable-line react-hooks/exhaustive-deps

  return <div className="note-editor" ref={parent} data-path={path} />;
}
