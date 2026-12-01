import { test } from 'node:test';
import assert from 'node:assert/strict';
import { embedSize, frontmatter, missionNote, parseWikilink, sectionOf, wikilinkLabel } from '../src/noteText.ts';
import { conflictCopyPath, merge3, minimalChange, planConflict } from '../src/noteSync.ts';
import { foldersAbove, newNotePath, treeLeft, treeRight, treeRows } from '../src/notesTree.ts';
import { normalize, rankPalette, score, type PaletteItem } from '../src/palette.ts';
import { continueList, taskAt, toggledStatus } from '../src/components/editor/markdownEdit.ts';
import type { TreeEntry } from '../src/vaultApi.ts';

test('frontmatter: the block at the start, with its fields; none elsewhere', () => {
  const fm = frontmatter('---\nid: abc\nestado: aberto\ntags:\n---\n# Título\n');
  assert.deepEqual(fm?.fields, { id: 'abc', estado: 'aberto', tags: '' });
  assert.equal(fm?.end, '---\nid: abc\nestado: aberto\ntags:\n---\n'.length);
  assert.equal(frontmatter('# Título\n---\na: b\n---\n'), undefined);
});

test('wikilinks: target, section and alias; the label is the alias or the file name', () => {
  assert.deepEqual(parseWikilink('Pasta/Nota#Seção|apelido'), { target: 'Pasta/Nota', section: 'Seção', alias: 'apelido' });
  assert.deepEqual(parseWikilink('Nota'), { target: 'Nota' });
  assert.equal(wikilinkLabel('Prática/Tarefas/Brave/Docs|Docs'), 'Docs');
  assert.equal(wikilinkLabel('Recursos/Matrícula.md'), 'Matrícula');
  assert.equal(wikilinkLabel('Nota#Fim'), 'Nota › Fim');
  assert.equal(wikilinkLabel('#Fim'), 'Fim');
  assert.deepEqual(embedSize('300'), { width: 300 });
  assert.deepEqual(embedSize('300x200'), { width: 300, height: 200 });
  assert.deepEqual(embedSize('legenda'), {});
});

test('sections: a heading down to the next one of its level or higher, accents and case aside', () => {
  const text = '---\na: 1\n---\n# Um\nx\n## Dois\ny\n### Três\nz\n## Quatro\nw\n';
  assert.equal(sectionOf(text, 'dois'), '## Dois\ny\n### Três\nz');
  assert.equal(sectionOf(text, 'TRES'), '### Três\nz');
  assert.equal(sectionOf(text, undefined), '# Um\nx\n## Dois\ny\n### Três\nz\n## Quatro\nw\n');
});

test("a mission's note: the group id, its tabs and its dated notes", () => {
  const note = [
    '---', 'id: g1', 'cor: blue', 'estado: aberto', '---',
    '- [Docs](https://docs.example/a)', '- [com \\] colchete](https://x.example/b)', 'https://nua.example/c', 'texto solto',
    '', '## Notas', '- 2026-11-30 14:02 ligar para o banco', '- 2026-12-01 09:15 feito', '- [link na nota](https://n.example)',
    '<!--celular-->', '## 📱 Pixel', '- [cel](https://cel.example)',
  ].join('\n');
  const parsed = missionNote(note);
  assert.equal(parsed.groupId, 'g1');
  assert.deepEqual(parsed.tabs.map((tab) => tab.url), ['https://docs.example/a', 'https://x.example/b', 'https://nua.example/c']);
  assert.equal(parsed.tabs[1]!.title, 'com ] colchete');
  assert.deepEqual(parsed.notes, [
    { at: '2026-11-30 14:02', text: 'ligar para o banco' },
    { at: '2026-12-01 09:15', text: 'feito' },
  ]);
});

test('merge: changes on different lines join; the same line changed twice is a conflict', () => {
  const base = 'a\nb\nc\nd';
  assert.deepEqual(merge3(base, 'a\nB\nc\nd', 'a\nb\nc\nD'), { clean: true, text: 'a\nB\nc\nD' });
  assert.deepEqual(merge3(base, 'a\nb\nc\nd\ne', 'z\na\nb\nc\nd'), { clean: true, text: 'z\na\nb\nc\nd\ne' });
  assert.deepEqual(merge3(base, 'a\nc\nd', 'a\nb\nc\nd\nfim'), { clean: true, text: 'a\nc\nd\nfim' });
  assert.equal(merge3(base, 'a\nX\nc\nd', 'a\nY\nc\nd').clean, false);
  assert.deepEqual(merge3(base, 'a\nX\nc\nd', 'a\nX\nc\nd'), { clean: true, text: 'a\nX\nc\nd' });
  assert.deepEqual(merge3(base, base, 'nova'), { clean: true, text: 'nova' });
});

test('conflict plan: merge when possible, recreate a deleted note, else keep theirs and copy mine', () => {
  assert.deepEqual(planConflict('a\nx\nb', 'a\nx\nB', { text: 'A\nx\nb', version: 'v2' }), { kind: 'merged', text: 'A\nx\nB', version: 'v2' });
  assert.deepEqual(planConflict('a', 'meu', { text: null, version: null }), { kind: 'recreate', text: 'meu' });
  assert.deepEqual(planConflict('a', 'meu', { text: 'deles', version: 'v2' }), { kind: 'copy', theirs: 'deles', version: 'v2', mine: 'meu' });
  assert.equal(conflictCopyPath('Recursos/Ideia.md', new Date(2026, 11, 1, 9, 5)), 'Recursos/Ideia (conflito 2026-12-01 09h05).md');
});

test('minimal change: one replacement between the common start and end', () => {
  assert.deepEqual(minimalChange('abcdef', 'abXYef'), { from: 2, to: 4, insert: 'XY' });
  assert.deepEqual(minimalChange('abc', 'abc'), undefined);
  assert.deepEqual(minimalChange('aaa', 'aaaa'), { from: 3, to: 3, insert: 'a' });
});

const TREE: TreeEntry[] = [
  { name: 'Prática', path: 'Prática', kind: 'pasta', children: [
    { name: 'Tarefas', path: 'Prática/Tarefas', kind: 'pasta', children: [{ name: 'X.md', path: 'Prática/Tarefas/X.md', kind: 'nota' }] },
    { name: 'Projetos.md', path: 'Prática/Projetos.md', kind: 'nota' },
  ] },
  { name: 'img.png', path: 'img.png', kind: 'anexo' },
];

test('tree: open folders show their entries; ← closes or goes up, → opens or goes in', () => {
  const closed = treeRows(TREE, new Set());
  assert.deepEqual(closed.map((row) => row.entry.path), ['Prática', 'img.png']);
  const open = treeRows(TREE, new Set(foldersAbove('Prática/Tarefas/X.md')));
  assert.deepEqual(open.map((row) => `${row.depth}:${row.entry.name}`), ['0:Prática', '1:Tarefas', '2:X.md', '1:Projetos.md', '0:img.png']);
  assert.deepEqual(treeLeft(open, 2), { select: 1 });
  assert.deepEqual(treeLeft(open, 1), { select: 1, close: 'Prática/Tarefas' });
  assert.deepEqual(treeRight(closed, 0), { select: 0, open: 'Prática' });
  assert.deepEqual(treeRight(open, 0), { select: 1 });
  assert.equal(treeRight(open, 3), 'file');
});

test('new note names: in the default folder unless a folder was typed, never outside the vault', () => {
  assert.equal(newNotePath('Ideia', 'Caixa'), 'Caixa/Ideia.md');
  assert.equal(newNotePath('Recursos/Ideia.md', 'Caixa'), 'Recursos/Ideia.md');
  assert.equal(newNotePath('Ideia', ''), 'Ideia.md');
  assert.equal(newNotePath('../fora', ''), undefined);
  assert.equal(newNotePath('.obsidian/x', ''), undefined);
  assert.equal(newNotePath('  ', ''), undefined);
});

test('palette: accents and case aside, whole words before letters in order, notes by name before content', () => {
  assert.equal(normalize('Graduação UFABC 🎓'), 'graduacao ufabc');
  assert.ok(score('grad', 'Graduação UFABC') > score('ufa', 'Graduação UFABC'));
  assert.ok(score('ufa', 'Graduação UFABC') > score('gdc', 'Graduação UFABC'));
  assert.equal(score('xyz', 'Graduação'), 0);
  assert.ok(score('matricula 2027', 'Matrícula 2027.1') > 0);
  const items: PaletteItem[] = [
    { kind: 'tela', id: 'projetos', label: 'Projetos' },
    { kind: 'missao', id: 'm1', label: 'Matrícula do quadrimestre' },
    { kind: 'projeto', id: 'UFABC', label: 'Graduação UFABC', area: 'UFABC' },
  ];
  const notes: PaletteItem[] = [
    { kind: 'nota', id: 'Rec/Outra.md', label: 'Outra', hint: 'fala de matrícula' },
    { kind: 'nota', id: 'Rec/Matrícula 2027.md', label: 'Matrícula 2027' },
  ];
  assert.deepEqual(rankPalette('matr', items, notes).map((item) => item.id), ['m1', 'Rec/Matrícula 2027.md', 'Rec/Outra.md']);
  assert.deepEqual(rankPalette('', items, notes).map((item) => item.id), ['projetos', 'UFABC']);
});

test('tasks: the checkbox and its status, Obsidian statuses included', () => {
  assert.deepEqual(taskAt('  - [ ] comprar pão'), { markFrom: 2, boxFrom: 4, boxTo: 7, status: ' ', textFrom: 8 });
  assert.equal(taskAt('1. [/] em andamento')?.status, '/');
  assert.equal(taskAt('- [x]')?.status, 'x');
  assert.equal(taskAt('- [link](x)'), undefined);
  assert.equal(taskAt('texto [ ] solto'), undefined);
  assert.equal(toggledStatus(' '), 'x');
  assert.equal(toggledStatus('x'), ' ');
  assert.equal(toggledStatus('/'), ' ');
});

test('Enter in a list: the same marker (next number, empty box), and an empty item ends the list', () => {
  assert.deepEqual(continueList('- item'), { kind: 'continue', insert: '\n- ' });
  assert.deepEqual(continueList('\t- [x] feito'), { kind: 'continue', insert: '\n\t- [ ] ' });
  assert.deepEqual(continueList('9. nove'), { kind: 'continue', insert: '\n10. ' });
  assert.deepEqual(continueList('- [ ] '), { kind: 'end', markerLength: 6 });
  assert.equal(continueList('parágrafo'), undefined);
});
