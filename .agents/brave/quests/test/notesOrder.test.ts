import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isHiddenPath, planMove, visibleTree } from '../src/notesTree.ts';
import type { TreeEntry } from '../src/vaultApi.ts';

const nota = (path: string): TreeEntry => ({ name: path.split('/').pop()!, path, kind: 'nota' });
const pasta = (path: string, children: TreeEntry[]): TreeEntry => ({ name: path.split('/').pop()!, path, kind: 'pasta', children });

const tree: TreeEntry[] = [
  pasta('Prática', [nota('Prática/Projetos.md')]),
  pasta('Recursos', [
    pasta('Recursos/A', [nota('Recursos/A/x.md'), nota('Recursos/A/y.md')]),
    pasta('Recursos/B', []),
    nota('Recursos/c.md'),
    nota('Recursos/d.md'),
  ]),
  nota('raiz.md'),
];

test('Prática/ is hidden from Notas, whole', () => {
  assert.equal(isHiddenPath('Prática'), true);
  assert.equal(isHiddenPath('Prática/Tarefas/Brave/Docs.md'), true);
  assert.equal(isHiddenPath('Recursos/Prática/x.md'), false);
  assert.equal(isHiddenPath('Práticas.md'), false);
  assert.deepEqual(visibleTree(tree).map((entry) => entry.path), ['Recursos', 'raiz.md']);
});

test('Shift+↑↓ swaps with the sibling shown, and the edges stay put', () => {
  assert.deepEqual(planMove(tree, 'Recursos/c.md', 'up'), { from: 'Recursos/c.md', folder: 'Recursos', order: ['A', 'c.md', 'B', 'd.md'] });
  assert.deepEqual(planMove(tree, 'Recursos/c.md', 'down'), { from: 'Recursos/c.md', folder: 'Recursos', order: ['A', 'B', 'd.md', 'c.md'] });
  assert.equal(planMove(tree, 'Recursos/A', 'up'), undefined);
  assert.equal(planMove(tree, 'Recursos/d.md', 'down'), undefined);
});

test('the hidden Prática keeps its place when its visible neighbours swap', () => {
  assert.deepEqual(planMove(tree, 'Recursos', 'down'), { from: 'Recursos', folder: '', order: ['Prática', 'raiz.md', 'Recursos'] });
  assert.equal(planMove(tree, 'Recursos', 'up'), undefined);
});

test('Shift+← leaves the folder to just after it; the root has nowhere to go', () => {
  assert.deepEqual(planMove(tree, 'Recursos/A/x.md', 'out'), { from: 'Recursos/A/x.md', folder: 'Recursos', order: ['A', 'x.md', 'B', 'c.md', 'd.md'] });
  assert.equal(planMove(tree, 'raiz.md', 'out'), undefined);
});

test('Shift+→ goes to the end of the folder above, and only a folder above counts', () => {
  assert.deepEqual(planMove(tree, 'Recursos/c.md', 'in'), { from: 'Recursos/c.md', folder: 'Recursos/B', order: ['c.md'] });
  assert.equal(planMove(tree, 'Recursos/d.md', 'in'), undefined);
  assert.equal(planMove(tree, 'Recursos/A', 'in'), undefined);
  assert.deepEqual(planMove(tree, 'raiz.md', 'in'), { from: 'raiz.md', folder: 'Recursos', order: ['A', 'B', 'c.md', 'd.md', 'raiz.md'] });
});

test('a name already at the destination is refused with a reason', () => {
  const clash = [pasta('P', [pasta('P/Q', [nota('P/Q/n.md')]), nota('P/n.md')])];
  assert.deepEqual(planMove(clash, 'P/n.md', 'in'), { why: 'Já existe “n.md” em Q.' });
  assert.deepEqual(planMove(clash, 'P/Q/n.md', 'out'), { why: 'Já existe “n.md” em P.' });
});
