/**
 * Live preview for CodeMirror 6, as in Obsidian's default mode: the Markdown is
 * rendered everywhere except on the lines the cursor (or a selection) is on,
 * which show the raw text to edit. Blocks (frontmatter, code) go raw as a whole
 * while the cursor is anywhere inside them. An unfocused editor renders all.
 *
 * Covered: headings, bold/italic/strike/inline code, Markdown links and bare
 * URLs, [[wikilinks]] (click opens the note), ![[embeds]] (images, PDFs and
 * notes, a note's section with #), images, task checkboxes with Obsidian's
 * statuses (click toggles), bullets, quotes, rules, #tags, the frontmatter
 * (collapsed to one line) and fenced code (plugin blocks such as dataview and
 * tasks are shown as code, never run).
 *
 * The page plugs in through `editorHost`: following a link, resolving an embed
 * and fetching attachments are the screen's business (it knows the service).
 */

import { EditorState, Facet, StateEffect, StateField, type Extension, type Range } from '@codemirror/state';
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view';
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import type { SyntaxNode } from '@lezer/common';
import { embedSize, frontmatter, isImage, isPdf, parseWikilink, sectionOf, wikilinkLabel } from '../../noteText.ts';
import { isClosedStatus, taskAt, toggledStatus } from './markdownEdit.ts';
import { markdownLanguage } from './markdownLang.ts';

export type LinkKind = 'wiki' | 'md' | 'url';

export interface EditorHost {
  /** Path of the note on screen: links resolve from it. */
  path: string;
  /** Follow a link: a wikilink's inside (`a#b|c`), a Markdown href, or an external URL. */
  follow: (link: string, kind: LinkKind) => void;
  /** A vault file an embed or image points to, as a path (undefined: nowhere). */
  resolve: (link: string) => Promise<{ path: string | null; exists: boolean; section: string | null } | undefined>;
  /** An attachment as a URL the page can show (a blob URL). */
  attachment: (path: string) => Promise<string | undefined>;
  /** A note's text, for embeds. */
  read: (path: string) => Promise<string | undefined>;
  /** How deep in embeds this editor is (0 = the note itself): past 2, an embed is just a link. */
  depth: number;
}

export const editorHost = Facet.define<EditorHost, EditorHost | undefined>({ combine: (values) => values[0] });

const setFocus = StateEffect.define<boolean>();
const focused = StateField.define<boolean>({
  create: () => false,
  update: (value, tr) => tr.effects.reduce((current, effect) => (effect.is(setFocus) ? effect.value : current), value),
});

// --- Widgets -------------------------------------------------------------------

const element = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string) => {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

/** A click on a rendered element must not move the cursor there (that would turn it raw). */
const onPress = (node: HTMLElement, action: (event: MouseEvent) => void) =>
  node.addEventListener('mousedown', (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    action(event);
  });

class CheckboxWidget extends WidgetType {
  readonly status: string;
  readonly at: number;
  constructor(status: string, at: number) {
    super();
    this.status = status;
    this.at = at;
  }
  eq(other: CheckboxWidget) {
    return other.status === this.status && other.at === this.at;
  }
  toDOM(view: EditorView) {
    const box = element('span', `cm-lp-checkbox cm-lp-checkbox--${this.status === ' ' ? 'open' : isClosedStatus(this.status) ? (this.status === '-' ? 'cancelled' : 'done') : 'other'}`);
    box.setAttribute('role', 'checkbox');
    box.setAttribute('aria-checked', String(this.status !== ' '));
    if (this.status !== ' ' && this.status.toLowerCase() !== 'x') box.append(element('span', 'cm-lp-checkbox-glyph', this.status === '-' ? '✕' : this.status));
    if (!view.state.readOnly)
      onPress(box, () => view.dispatch({ changes: { from: this.at + 1, to: this.at + 2, insert: toggledStatus(this.status) } }));
    return box;
  }
}

class BulletWidget extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    return element('span', 'cm-lp-bullet', '•');
  }
}

class RuleWidget extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    return element('span', 'cm-lp-rule');
  }
}

class CodeLabelWidget extends WidgetType {
  readonly info: string;
  constructor(info: string) {
    super();
    this.info = info;
  }
  eq(other: CodeLabelWidget) {
    return other.info === this.info;
  }
  toDOM() {
    return element('span', 'cm-lp-code-label', this.info);
  }
}

class FrontmatterWidget extends WidgetType {
  readonly summary: string;
  constructor(summary: string) {
    super();
    this.summary = summary;
  }
  eq(other: FrontmatterWidget) {
    return other.summary === this.summary;
  }
  toDOM(view: EditorView) {
    const box = element('div', 'cm-lp-frontmatter');
    box.append(element('span', 'cm-lp-frontmatter-label', 'propriedades'), element('span', 'cm-lp-frontmatter-fields', this.summary));
    if (!view.state.readOnly) onPress(box, () => (view.focus(), view.dispatch({ selection: { anchor: 4 } })));
    return box;
  }
}

class WikilinkWidget extends WidgetType {
  readonly inner: string;
  constructor(inner: string) {
    super();
    this.inner = inner;
  }
  eq(other: WikilinkWidget) {
    return other.inner === this.inner;
  }
  toDOM(view: EditorView) {
    const link = element('span', 'cm-lp-wikilink', wikilinkLabel(this.inner));
    link.title = parseWikilink(this.inner).target;
    onPress(link, () => view.state.facet(editorHost)?.follow(this.inner, 'wiki'));
    return link;
  }
}

/** Fills `holder` with the image at `src` (a URL, or a path in the vault seen from the note). */
function fillImage(view: EditorView, holder: HTMLElement, src: string, alt: string, size: { width?: number; height?: number }) {
  const host = view.state.facet(editorHost);
  const show = (url: string | undefined) => {
    if (!url) {
      holder.replaceChildren(element('span', 'cm-lp-missing', `imagem não encontrada: ${src}`));
      return;
    }
    const img = document.createElement('img');
    img.alt = alt;
    if (size.width) img.style.width = `${size.width}px`;
    if (size.height) img.style.height = `${size.height}px`;
    img.addEventListener('load', () => view.requestMeasure());
    img.src = url;
    holder.replaceChildren(img);
  };
  if (/^(https?:|data:|blob:)/i.test(src)) return show(src);
  if (!host) return show(undefined);
  void host.resolve(src).then((target) => (target?.path && target.exists ? host.attachment(target.path).then(show) : show(undefined)));
}

class ImageWidget extends WidgetType {
  readonly src: string;
  readonly alt: string;
  constructor(src: string, alt: string) {
    super();
    this.src = src;
    this.alt = alt;
  }
  eq(other: ImageWidget) {
    return other.src === this.src && other.alt === this.alt;
  }
  toDOM(view: EditorView) {
    const holder = element('span', 'cm-lp-image');
    fillImage(view, holder, this.src, this.alt, embedSize(this.alt));
    return holder;
  }
}

class EmbedWidget extends WidgetType {
  private nested: EditorView | undefined;
  readonly inner: string;
  constructor(inner: string) {
    super();
    this.inner = inner;
  }
  eq(other: EmbedWidget) {
    return other.inner === this.inner;
  }
  toDOM(view: EditorView) {
    const host = view.state.facet(editorHost);
    const { target, alias } = parseWikilink(this.inner);
    const box = element('span', 'cm-lp-embed');
    if (!host || host.depth >= 2) {
      box.append(new WikilinkWidget(this.inner).toDOM(view));
      return box;
    }
    if (isImage(target)) {
      fillImage(view, box, this.inner.split('|')[0]!, alias ?? '', embedSize(alias));
      return box;
    }
    box.classList.add('cm-lp-embed--block');
    box.append(element('span', 'cm-lp-missing', 'carregando…'));
    void host.resolve(this.inner).then(async (resolved) => {
      if (!resolved?.path || !resolved.exists) {
        box.replaceChildren(element('span', 'cm-lp-missing', `não encontrado: ${wikilinkLabel(this.inner)}`));
        return;
      }
      const path = resolved.path;
      if (isPdf(path)) {
        const url = await host.attachment(path);
        const frame = document.createElement('iframe');
        frame.className = 'cm-lp-pdf';
        if (url) frame.src = url;
        box.replaceChildren(frame);
        return view.requestMeasure();
      }
      if (!/\.md$/i.test(path)) {
        box.replaceChildren(new WikilinkWidget(this.inner).toDOM(view));
        return;
      }
      const text = await host.read(path);
      const head = element('span', 'cm-lp-embed-title', wikilinkLabel(this.inner));
      onPress(head, () => host.follow(this.inner, 'wiki'));
      const body = element('span', 'cm-lp-embed-body');
      box.replaceChildren(head, body);
      this.nested = new EditorView({
        parent: body,
        state: EditorState.create({
          doc: text === undefined ? '' : sectionOf(text, resolved.section ?? undefined).trim(),
          extensions: [livePreview({ ...host, path, depth: host.depth + 1 }), EditorView.editable.of(false), EditorState.readOnly.of(true)],
        }),
      });
      view.requestMeasure();
    });
    return box;
  }
  destroy() {
    this.nested?.destroy();
  }
}

// --- Decorations -----------------------------------------------------------------

const hide = Decoration.replace({});
const mark = (className: string, attributes?: Record<string, string>) => Decoration.mark({ class: className, ...(attributes ? { attributes } : {}) });
const lineClass = (className: string) => Decoration.line({ class: className });

const childrenOf = (node: SyntaxNode, name: string) => {
  const out: SyntaxNode[] = [];
  for (let child = node.firstChild; child; child = child.nextSibling) if (child.name === name) out.push(child);
  return out;
};

function build(state: EditorState, hasFocus = state.field(focused, false) ?? false): DecorationSet {
  const doc = state.doc;
  const activeLines = new Set<number>();
  if (hasFocus)
    for (const range of state.selection.ranges)
      for (let line = doc.lineAt(range.from).number; line <= doc.lineAt(range.to).number; line++) activeLines.add(line);
  const lineActive = (pos: number) => activeLines.has(doc.lineAt(pos).number);
  const rangeActive = (from: number, to: number) => {
    for (let line = doc.lineAt(from).number; line <= doc.lineAt(to).number; line++) if (activeLines.has(line)) return true;
    return false;
  };
  const out: Range<Decoration>[] = [];
  const text = doc.toString();
  /** Ranges where line rules (tasks, bullets) don't apply: the frontmatter and code. */
  const raw: [number, number][] = [];

  const fm = frontmatter(text);
  let start = 0;
  if (fm) {
    const end = text[fm.end - 1] === '\n' ? fm.end - 1 : fm.end;
    raw.push([0, end]);
    start = end;
    if (!rangeActive(0, end)) {
      const summary = Object.entries(fm.fields)
        .map(([key, value]) => (value ? `${key}: ${value}` : key))
        .join(' · ');
      out.push(Decoration.replace({ widget: new FrontmatterWidget(summary), block: true }).range(0, end));
    } else for (let line = 1; line <= doc.lineAt(end).number; line++) out.push(lineClass('cm-lp-frontmatter-raw').range(doc.line(line).from));
  }

  const tree = ensureSyntaxTree(state, doc.length, 100) ?? syntaxTree(state);
  tree.iterate({
    from: start,
    enter: (ref) => {
      const node = ref.node;
      if (node.from < start) return node.to > start;
      const name = node.name;
      const off = !lineActive(node.from);
      if (name === 'FencedCode') {
        const first = doc.lineAt(node.from);
        const last = doc.lineAt(node.to);
        raw.push([node.from, node.to]);
        const active = rangeActive(node.from, node.to);
        for (let n = first.number; n <= last.number; n++) {
          const line = doc.line(n);
          const edge = n === first.number ? ' cm-lp-code--first' : n === last.number ? ' cm-lp-code--last' : '';
          out.push(lineClass(`cm-lp-code${edge}`).range(line.from));
        }
        if (!active) {
          const info = node.getChild('CodeInfo');
          const label = info ? doc.sliceString(info.from, info.to) : '';
          if (first.to > first.from) out.push(Decoration.replace({ widget: new CodeLabelWidget(label) }).range(first.from, first.to));
          const closing = childrenOf(node, 'CodeMark').find((codeMark) => codeMark.from >= last.from && last.number !== first.number);
          if (closing && last.to > last.from) out.push(hide.range(last.from, last.to));
        }
        return false;
      }
      const heading = /^ATXHeading(\d)$/.exec(name);
      if (heading) {
        out.push(lineClass(`cm-lp-h cm-lp-h${heading[1]}`).range(doc.lineAt(node.from).from));
        return true;
      }
      const setext = /^SetextHeading(\d)$/.exec(name);
      if (setext) {
        out.push(lineClass(`cm-lp-h cm-lp-h${setext[1]}`).range(doc.lineAt(node.from).from));
        return true;
      }
      switch (name) {
        case 'HeaderMark': {
          if (!off) return false;
          const line = doc.lineAt(node.from);
          const to = node.to < line.to && text[node.to] === ' ' ? node.to + 1 : node.to;
          const from = node.from > line.from && text[node.from - 1] === ' ' ? node.from - 1 : node.from;
          out.push(hide.range(node.from === line.from ? node.from : from, node.from === line.from ? to : node.to));
          return false;
        }
        case 'Emphasis':
          out.push(mark('cm-lp-em').range(node.from, node.to));
          return true;
        case 'StrongEmphasis':
          out.push(mark('cm-lp-strong').range(node.from, node.to));
          return true;
        case 'Strikethrough':
          out.push(mark('cm-lp-strike').range(node.from, node.to));
          return true;
        case 'InlineCode':
          out.push(mark('cm-lp-inline-code').range(node.from, node.to));
          return true;
        case 'EmphasisMark':
        case 'StrikethroughMark':
        case 'CodeMark':
          if (off && node.to > node.from) out.push(hide.range(node.from, node.to));
          return false;
        case 'Link': {
          const marks = childrenOf(node, 'LinkMark');
          const url = node.getChild('URL');
          const href = url ? doc.sliceString(url.from, url.to) : '';
          const close = marks.find((linkMark) => doc.sliceString(linkMark.from, linkMark.to) === ']');
          if (!off || !close || !href) {
            out.push(mark('cm-lp-link-raw').range(node.from, node.to));
            return false;
          }
          out.push(hide.range(node.from, node.from + 1));
          if (close.from > node.from + 1)
            out.push(mark('cm-lp-link', { 'data-link': href, 'data-kind': /^[a-z][\w+.-]*:/i.test(href) ? 'url' : 'md', title: href }).range(node.from + 1, close.from));
          out.push(hide.range(close.from, node.to));
          return false;
        }
        case 'Image': {
          const url = node.getChild('URL');
          if (off && url) {
            const alt = doc.sliceString(node.from + 2, childrenOf(node, 'LinkMark').find((linkMark) => doc.sliceString(linkMark.from, linkMark.to) === ']')?.from ?? node.from + 2);
            out.push(Decoration.replace({ widget: new ImageWidget(doc.sliceString(url.from, url.to), alt) }).range(node.from, node.to));
          } else out.push(mark('cm-lp-link-raw').range(node.from, node.to));
          return false;
        }
        case 'Autolink': {
          const url = node.getChild('URL');
          if (!url) return false;
          const href = doc.sliceString(url.from, url.to);
          if (off) {
            out.push(hide.range(node.from, url.from), hide.range(url.to, node.to));
            out.push(mark('cm-lp-link', { 'data-link': href, 'data-kind': 'url' }).range(url.from, url.to));
          } else out.push(mark('cm-lp-link-raw').range(node.from, node.to));
          return false;
        }
        case 'URL': {
          // A bare URL (GFM autolink); the ones inside links and images were handled with them.
          const href = doc.sliceString(node.from, node.to);
          out.push(mark(off ? 'cm-lp-link' : 'cm-lp-link-raw', off ? { 'data-link': href, 'data-kind': /^www\./i.test(href) ? 'url' : 'url' } : undefined).range(node.from, node.to));
          return false;
        }
        case 'Wikilink': {
          const inner = doc.sliceString(node.from + 2, node.to - 2);
          out.push(off ? Decoration.replace({ widget: new WikilinkWidget(inner) }).range(node.from, node.to) : mark('cm-lp-link-raw').range(node.from, node.to));
          return false;
        }
        case 'Embed': {
          const inner = doc.sliceString(node.from + 3, node.to - 2);
          out.push(off ? Decoration.replace({ widget: new EmbedWidget(inner) }).range(node.from, node.to) : mark('cm-lp-link-raw').range(node.from, node.to));
          return false;
        }
        case 'Tag':
          out.push(mark('cm-lp-tag').range(node.from, node.to));
          return false;
        case 'Blockquote': {
          for (let n = doc.lineAt(node.from).number; n <= doc.lineAt(node.to).number; n++) out.push(lineClass('cm-lp-quote').range(doc.line(n).from));
          return true;
        }
        case 'QuoteMark':
          if (off) out.push(hide.range(node.from, node.to < doc.lineAt(node.from).to && text[node.to] === ' ' ? node.to + 1 : node.to));
          return false;
        case 'HorizontalRule': {
          const line = doc.lineAt(node.from);
          if (off) out.push(Decoration.replace({ widget: new RuleWidget() }).range(node.from, node.to));
          out.push(lineClass('cm-lp-hr').range(line.from));
          return false;
        }
        case 'ListMark': {
          const line = doc.lineAt(node.from);
          if (off && node.parent?.parent?.name === 'BulletList' && !taskAt(line.text))
            out.push(Decoration.replace({ widget: new BulletWidget() }).range(node.from, node.to));
          return false;
        }
        case 'CommentBlock':
        case 'Comment':
          out.push(mark('cm-lp-comment').range(node.from, node.to));
          return false;
        case 'Table':
          for (let n = doc.lineAt(node.from).number; n <= doc.lineAt(node.to).number; n++) out.push(lineClass('cm-lp-table').range(doc.line(n).from));
          return false;
        default:
          return true;
      }
    },
  });

  // Tasks: Obsidian's statuses ([ ], [x], [/], [-], [?]...), outside code and the frontmatter.
  const inRaw = (pos: number) => raw.some(([from, to]) => pos >= from && pos <= to);
  for (let n = doc.lineAt(start).number; n <= doc.lines; n++) {
    const line = doc.line(n);
    const task = taskAt(line.text);
    if (!task || inRaw(line.from)) continue;
    out.push(lineClass('cm-lp-task').range(line.from));
    if (!activeLines.has(n)) out.push(Decoration.replace({ widget: new CheckboxWidget(task.status, line.from + task.boxFrom) }).range(line.from + task.markFrom, line.from + task.textFrom));
    if (isClosedStatus(task.status) && line.to > line.from + task.textFrom) out.push(mark('cm-lp-done').range(line.from + task.textFrom, line.to));
  }

  return Decoration.set(out, true);
}

/** The preview's decorations for a state (needs `markdownLanguage`), as if the editor had the focus or not. For tests. */
export const previewDecorations = (state: EditorState, hasFocus: boolean) => build(state, hasFocus);

const decorations = StateField.define<DecorationSet>({
  create: (state) => build(state),
  update(value, tr) {
    if (tr.docChanged || tr.selection || tr.effects.some((effect) => effect.is(setFocus)) || syntaxTree(tr.state) !== syntaxTree(tr.startState))
      return build(tr.state);
    return value.map(tr.changes);
  },
  provide: (field) => EditorView.decorations.from(field),
});

/** A click on a rendered link (not on the raw line being edited) follows it. */
const followOnClick = EditorView.domEventHandlers({
  mousedown(event, view) {
    const target = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>('[data-link]') : null;
    if (!target || event.button !== 0) return false;
    event.preventDefault();
    view.state.facet(editorHost)?.follow(target.dataset.link!, (target.dataset.kind as LinkKind) ?? 'md');
    return true;
  },
});

/** The link under the cursor (for Ctrl+Enter), as `follow` takes it. */
export function linkAt(state: EditorState, pos: number): { link: string; kind: LinkKind } | undefined {
  const tree = syntaxTree(state);
  for (const side of [-1, 1] as const) {
    for (let node: SyntaxNode | null = tree.resolveInner(pos, side); node; node = node.parent) {
      if (node.name === 'Wikilink') return { link: state.sliceDoc(node.from + 2, node.to - 2), kind: 'wiki' };
      if (node.name === 'Embed') return { link: state.sliceDoc(node.from + 3, node.to - 2), kind: 'wiki' };
      if (node.name === 'Link' || node.name === 'Image' || node.name === 'Autolink') {
        const url = node.getChild('URL');
        if (!url) return undefined;
        const href = state.sliceDoc(url.from, url.to);
        return { link: href, kind: /^[a-z][\w+.-]*:/i.test(href) ? 'url' : 'md' };
      }
      if (node.name === 'URL') return { link: state.sliceDoc(node.from, node.to), kind: 'url' };
    }
  }
  return undefined;
}

/** The language, the live preview and its host: everything a note view (or an embedded one) needs. */
export function livePreview(host: EditorHost): Extension {
  return [
    markdownLanguage,
    editorHost.of(host),
    focused,
    EditorView.focusChangeEffect.of((_, focusing) => setFocus.of(focusing)),
    decorations,
    followOnClick,
    EditorView.lineWrapping,
  ];
}
