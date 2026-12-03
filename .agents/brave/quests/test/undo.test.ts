import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isUndoKey, undoMessage, UNDO_MS } from '../src/useUndo.ts';
import { projectActionToWire } from '../src/vaultApi.ts';

const key = (k: string, mods: Partial<Record<'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey', boolean>> = {}) => ({
  key: k, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...mods,
});

test('undo key: Ctrl+Z or Cmd+Z, never with Shift (redo) or Alt', () => {
  assert.equal(isUndoKey(key('z', { ctrlKey: true })), true);
  assert.equal(isUndoKey(key('Z', { ctrlKey: true })), true); // Caps Lock
  assert.equal(isUndoKey(key('z', { metaKey: true })), true);
  assert.equal(isUndoKey(key('z')), false);
  assert.equal(isUndoKey(key('z', { ctrlKey: true, shiftKey: true })), false);
  assert.equal(isUndoKey(key('z', { ctrlKey: true, altKey: true })), false);
  assert.equal(isUndoKey(key('y', { ctrlKey: true })), false);
});

test('snackbar sentence and time', () => {
  assert.equal(undoMessage('Arquivado'), 'Arquivado · Ctrl+Z desfaz');
  assert.equal(UNDO_MS, 6000);
});

test('wire: project actions go out in Portuguese', () => {
  const plain = (a: Parameters<typeof projectActionToWire>[0]) => JSON.parse(JSON.stringify(projectActionToWire(a)));
  assert.deepEqual(plain({ action: 'criarArea', title: 'Novo' }), { acao: 'criarArea', titulo: 'Novo' });
  assert.deepEqual(plain({ action: 'ordenarArea', area: 'A', before: 'B' }), { acao: 'ordenarArea', area: 'A', antes: 'B' });
  assert.deepEqual(plain({ action: 'agrupar', areas: ['A', 'B'], title: 'G' }), { acao: 'agrupar', areas: ['A', 'B'], titulo: 'G' });
  assert.deepEqual(plain({ action: 'promover', id: 'x', version: 'v' }), { acao: 'promover', id: 'x', versao: 'v' });
  assert.deepEqual(plain({ action: 'arquivarArea', area: 'A' }), { acao: 'arquivarArea', area: 'A' });
  assert.deepEqual(plain({ action: 'apagarArquivo', area: 'A' }), { acao: 'apagarArquivo', area: 'A' });
});
