// The live preview's decorations, computed from the editor state alone (no DOM):
// rendered everywhere but on the cursor's line, blocks raw as a whole.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EditorSelection, EditorState } from '@codemirror/state';
import { markdownLanguage } from '../src/components/editor/markdownLang.ts';
import { previewDecorations } from '../src/components/editor/livePreview.ts';

/** Each decoration as "kind@line:text": the widget's class, the mark/line class, or "hide". */
function describe(doc: string, cursor: number | null): string[] {
  const state = EditorState.create({ doc, extensions: [markdownLanguage], ...(cursor === null ? {} : { selection: EditorSelection.cursor(cursor) }) });
  const out: string[] = [];
  previewDecorations(state, cursor !== null).between(0, doc.length, (from, to, value) => {
    const spec = value.spec as { widget?: object; class?: string };
    const kind = spec.widget ? spec.widget.constructor.name : spec.class ? spec.class : 'hide';
    out.push(`${kind}@${state.doc.lineAt(from).number}:${doc.slice(from, to)}`);
  });
  return out;
}

const DOC = [
  '---', 'id: abc', '---', // 1-3
  '# Título', // 4
  'Texto **forte** e *leve* com [[Pasta/Nota|apelido]] e [site](https://ex.org).', // 5
  '- [ ] tarefa aberta', // 6
  '- [x] tarefa feita', // 7
  '![[foto.png]]', // 8
  '```dataview', 'TABLE x', '```', // 9-11
  '- item #tag', // 12
].join('\n');

test('unfocused: everything renders (frontmatter folded, marks hidden, links and boxes as widgets)', () => {
  const all = describe(DOC, null);
  assert.ok(all.includes('FrontmatterWidget@1:---\nid: abc\n---'));
  assert.ok(all.includes('hide@4:# '));
  assert.ok(all.includes('cm-lp-h cm-lp-h1@4:'));
  assert.ok(all.includes('cm-lp-strong@5:**forte**'));
  assert.equal(all.filter((d) => d === 'hide@5:**').length, 2);
  assert.ok(all.includes('WikilinkWidget@5:[[Pasta/Nota|apelido]]'));
  assert.ok(all.includes('cm-lp-link@5:site'));
  assert.ok(all.includes('hide@5:](https://ex.org)'));
  assert.ok(all.includes('CheckboxWidget@6:- [ ] '));
  assert.ok(all.includes('cm-lp-done@7:tarefa feita'));
  assert.ok(all.includes('EmbedWidget@8:![[foto.png]]'));
  assert.ok(all.includes('CodeLabelWidget@9:```dataview'));
  assert.ok(all.includes('hide@11:```'));
  assert.ok(all.includes('cm-lp-code cm-lp-code--first@9:'));
  assert.ok(all.includes('BulletWidget@12:-'));
  assert.ok(all.includes('cm-lp-tag@12:#tag'));
});

test('the cursor line shows its raw Markdown; the other lines stay rendered', () => {
  const line5 = DOC.indexOf('Texto');
  const decorations = describe(DOC, line5 + 3);
  assert.ok(!decorations.some((d) => d.startsWith('hide@5') || d.startsWith('WikilinkWidget@5')));
  assert.ok(decorations.includes('cm-lp-strong@5:**forte**'), 'styles stay, only the marks show');
  assert.ok(decorations.includes('hide@4:# '));
  assert.ok(decorations.includes('CheckboxWidget@6:- [ ] '));
});

test('blocks go raw as a whole: the cursor anywhere in the frontmatter or a code block', () => {
  const inFront = describe(DOC, DOC.indexOf('id:'));
  assert.ok(!inFront.some((d) => d.startsWith('FrontmatterWidget')));
  assert.ok(inFront.includes('cm-lp-frontmatter-raw@2:'));
  const inCode = describe(DOC, DOC.indexOf('TABLE'));
  assert.ok(!inCode.some((d) => d.startsWith('CodeLabelWidget') || d === 'hide@11:```'));
  assert.ok(inCode.includes('cm-lp-code@10:'), 'still drawn as code');
});

test('a task with an Obsidian status is a checkbox; text in a code block never is', () => {
  const doc = '- [/] em andamento\n```\n- [ ] dentro do código\n```';
  const all = describe(doc, null);
  assert.ok(all.includes('CheckboxWidget@1:- [/] '));
  assert.ok(!all.some((d) => d.startsWith('CheckboxWidget@3')));
});
